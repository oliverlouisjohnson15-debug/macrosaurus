# Goal-first onboarding: outcome before features, plan before paywall, account last

Written against: `f7fcc7d`

## Evidence chain

- Surface: first run for someone with no account. The render gate in `App` at
  `app/src/app.jsx:23898-23916` sends them through `Auth` (`app/src/app.jsx:5897`), then
  `EggPickerOnboarding` (`app/src/app.jsx:12838`), then the 4-step `Wizard`
  (`app/src/app.jsx:6079`), and only then into the app. After setup, the Premium week starts by itself
  (`app/src/app.jsx:23293-23303`).
- Problem: the first screen is a sign-in form (`if (!session) return <Auth />`, line 23900), so the
  account is asked for before the person has any reason to make one. The first question after that is
  "How well do you know macros?", which is about tooling rather than what they want. The goal comes
  third, inside "What are we aiming for?", on the same screen as eating style, pace and goal weight.
  Step 1 of `Wizard`, "About you", asks four questions on one screen (sex, age, height, weight), and
  units come on top. Nothing asks *why* they want the goal, so neither the plan nor the buddy can repeat
  it back. Premium is never shown during onboarding: the week starts silently after setup and the first
  pricing anyone sees is the recap on day 8.
- Design evidence: `DESIGN.md` is approved and current (35-reset). It governs this surface:
  - Type: "24/700 onboarding and step titles", and Silkscreen only for tracked numbers.
  - `Dialogue` is "the buddy's one voice … used on Today, check-ins, session done, **onboarding**".
  - `Menu` replaces "button pairs, choice cards" with rows of answers at least 44px tall and a ▶ cursor.
  - `Btn` A (gold) appears once per screen.
  - `Hero` is the one window per screen.
  - `HP`/`PipMeter` are the meters.
  - Motion is 150–250ms ease-out, and `prefers-reduced-motion` stops every loop.
- Product evidence:
  - The owner's brief (a goal-first onboarding framework) asks for one question per screen, no name
    field, no feature slides, and no sign-in before the paywall. It also asks for this order: goal →
    reassurance → why → hard inputs → generating → plan reveal with projected date → commitment →
    notifications → social proof → what you would leave behind → paywall → account.
  - `PREMIUM_GROWTH_PLAN.md` §1: the 7-day no-card Premium week is built and live.
  - `PREMIUM_GROWTH_PLAN.md` "What the data says": half of sign-ups never return after day 1.
- Owner: the `App` render gate, plus a new `Onboarding` component that sits beside `Wizard` in the
  "ONBOARDING WIZARD" block. `Wizard` itself stays as it is: "Full setup & recalculate" and fresh start
  still use it.
- Scope and affected surfaces:
  - first run when signed out
  - first run when signed in with no profile (people who already have an account)
  - `Auth`, which gains a "save your plan" sign-up mode
  - the Premium week start
  - the post-setup welcome
- Uncertainty:
  1. **Social proof.** There are 35 accounts and 0 paying users (PREMIUM_GROWTH_PLAN.md), so no real
     results exist yet to quote. This plan does **not** invent testimonials. The screen ships with an
     empty, consent-only quote list and skips itself until that list has entries for the person's goal.
  2. **Hard paywall.** The brief favours a hard paywall, but the shipped model is free plus a
     reverse-trial Premium week. Removing the free tier is a pricing and billing change that is out of
     scope here (see Stop conditions). The paywall moves to the end of onboarding and leads with the
     plans, but it keeps the no-card week and Free.

## Design decision

Replace the first run with one linear flow, one question per screen, that runs **before** any account
exists and stores its answers in a local draft. The order follows the brief and speaks in the buddy's
voice through the existing primitives:

- Calibration: goal → reassurance → why
- Inputs: one per screen
- A short "working it out" beat
- The plan reveal, which repeats the goal and the why and gives a projected date
- Commitment: commit → reminders → pick your egg (ownership)
- Proof, only if real quotes exist
- Premium, which also recaps their plan
- An account, created last, to save it all

There are no feature slides and no name field. The buddy is named at hatching, as now.

Rules:

- Every choice screen uses `Menu` inside a `Dialogue`, or a `Menu` under the 24/700 title. No new
  choice-card component.
- Numeric screens use the existing `Field` + `NumInput` (`inputMode="decimal"`, the native keypad) and
  `Seg` for units.
- One gold `Btn` per screen. On `Menu` screens, the tap is the answer and the screen moves on, so there
  is no Continue button.
- Every claim on screen must be true:
  - The projected date comes from the engine's existing weeks calculation.
  - The "working it out" labels name calculations that are really run.
  - The Premium screen does not say the plan will be lost. The draft is kept, and nothing counts down.

## Reuse

- `Dialogue` (`app/src/app.jsx:13628`), `Menu` (`:13687`), `Btn` (`:4604`), `Field` (`:4594`),
  `Seg` (`:4891`), `Hero` (`:4703`), `PipMeter` (`:5129`), `NumInput`, `PixelEgg`, `SpriteSheet`,
  `SPRITE_SPECIES` (`:8728`), `ACTIVITY` (`:20`)
- `Wizard`'s step chrome: the back arrow, the segmented step meter and the "n of N" count
  (`app/src/app.jsx:6202-6212`). Use it as the frame, but drop the "n of N" text, because the meter
  alone does not read as a long form.
- `Wizard`'s `profile` derivation, `E.computeInitialTargets`, the goal-weight checks and the
  weeks/`when` calculation (`app/src/app.jsx:6111-6127`, `:6175-6182`). **Lift these into a shared
  helper** (for example `deriveProfile(f, units)` and `projectGoal(profile)`) so `Wizard` and
  `Onboarding` cannot drift apart. That is the only new shared code.
- Egg grid from `EggPickerOnboarding` (`:12876-12888`), lifted into `EggGrid` and used by both.
- `pushEnable` / `pushSupported` (`app/src/app.jsx:20409`).
- `PremiumFrame`, `PremiumSpeaker`, `PREMIUM_PERKS`, `PRICE_MONTHLY_LABEL`, `PRICE_ANNUAL_LABEL`, and
  the existing checkout behind `openPremium` (`:23103`).
- `Auth` (`:5897`), which keeps all its sign-up handling (typo check, confirmation, already-registered).
- `saveProfile` (`:23635`) applies the draft. Do not add a second write path.
- Exemplar: `EggPickerOnboarding` familiarity screen (`Dialogue` + `Menu`), `:12857-12867`.

## Changes

1. `app/src/app.jsx`: new `Onboarding({ onFinish, onLogin })` component, near `Wizard`.
   - State is one `draft` object, mirrored to `localStorage['ms_onboarding_draft_v1']` on every
     answer and restored on mount, together with the step index.
   - Screens, in order. Each one fires `MTRACK('onboarding_step', { step: id })` when it is shown.

     | # | id | Screen | Primitive | Writes |
     |---|---|---|---|---|
     | 1 | `goal` | The buddy (egg sprite) says: "Hi! I'm your buddy. Well, I will be once I hatch. **What's your goal?**" The `Menu` reads: Lose fat · Build muscle · Eat better, hold my weight. In the footer, a text `Btn` reads "I already have an account", which calls `onLogin`. | `Dialogue` + `Menu` | `goalType` = `cut` / `gain` / `maintain` |
     | 2 | `fit` | The buddy (egg sprite) says something tied to the goal. For cut: "Good, that's what I'm for. I set your calories and protein, then retune them every week from your weigh-ins, so the plan follows your body instead of a formula." Gain and maintain get equivalent lines. The gold button reads "Let's go". | `Dialogue` + `Btn` A | — |
     | 3 | `why` | "Why does this matter to you?" The `Menu` reads: Feel confident in my body · More energy every day · Feel in control around food · Get stronger · My health | `Menu` | `profile.why` (key) |
     | 4 | `familiarity` | The existing question, "How well do you know macros?", with answers New to this / I've tracked before | `Dialogue` + `Menu` | `profile.newToTracking`, `lessonState` |
     | 5 | `sex` | "What sex should I calculate for?" with answers Male / Female. A one-line hint underneath: "Only used for the calorie maths." | `Menu` | `sex` |
     | 6 | `age` | "How old are you?" No intro line. A stepper (− 34 years +), per the page rule "an exact number in fixed steps". | Stepper, A "Continue" | `age` (13–100) |
     | 7 | `height` | "How tall are you?" | `Seg` cm / ft in + `NumInput` | `heightCm` |
     | 8 | `weight` | "What do you weigh today?" | `Seg` st lb / kg + `NumInput` | `weightKg`, `weight_unit` |
          | 9 | `activity` | "How active are you, day to day?" with "Not just the gym. Steps count too." Each row is priced before it is picked: label, the `ACTIVITY` description under it, and on the right the daily kcal it would give at a steady pace (Silkscreen figure, Plex "kcal"). A foot line reads "Daily target at a steady pace." | `Menu`-style rows | `activityLevel` |
     | 10 | `target` | Skipped for maintain. "Got a goal weight in mind?" The gold button reads "Continue". A text button, "Skip for now", leaves it empty. | `Field` + `NumInput` | `goalWeightKg` |
          | 11 | `pace` | Skipped for maintain. "How fast?" with "You can change it at any check-in." A `Seg` of Gentle (0.25) · Steady (0.5, default) · Faster (0.75). Each segment shows its rate and the kcal it would give. One ⓘ line: "Most people keep going longest on steady." Gold "Continue". | `Seg`, A | `rateKgPerWeek` |
     | 12 | `working` | Title "Building your plan". Three lines tick in one by one, about 700ms apart: "Your maintenance calories", "Protein to hold onto muscle", "Your weekly pace". Each gets a `Tick` once `E.computeInitialTargets` has really been run for it. The screen moves on by itself after about 2.2s. With `prefers-reduced-motion`, all three show ticked at once and the screen moves on after 600ms. | — | — |
     | 13 | `plan` | Title "Your plan is ready". `Hero` shows kcal at 48 in Silkscreen with "kcal" in Plex, then `PipMeter` rows for P/C/F with their gram numbers. Below that is the line "To {goal phrase}, because you want to {why phrase}." If `projectGoal` returns a date: "Around **{goal weight}** by **{Month Year}**." Then a `Section` "What happens next" with three rows: "Today: log your first meal", "Day 7: your first check-in, and I retune your numbers", "Week 4: your trend is clear enough to set a finish date" (for no goal weight) or "Week 4: we check the date still holds" (for a goal weight). Replace "Show me the maths" with one row, "How I worked this out ›" with "ⓘ Mifflin-St Jeor, then retuned from your weigh-ins" under it, which opens the maths. The gold button reads "Continue". | `Hero`, `PipMeter`, `Section` | — |
     | 14 | `commit` | The buddy says: "Ready to commit to {goal phrase}? You said you want to {why phrase}." The `Menu` reads: "Yes, I'm in" · "Not yet". Both answers move on, and the answer is recorded. | `Dialogue` + `Menu` | `onboarding.committed` |
     | 14b | `notyet` | Only after "Not yet". The buddy says: "That's fine. Most people start before they feel ready. Let's just do **today**, and see how it feels." The `Menu` reads: "OK, just today" · "Actually, I'm in". Both answers move on. This screen does not block or ask again. | `Dialogue` + `Menu` | `onboarding.committed` = `today` / `yes` |
     | 15 | `remind` | "Want a nudge to stay on track?", with the hint "One reminder a day if you haven't logged. Nothing else." The gold button reads "Turn on reminders" and calls `Notification.requestPermission()` only. The text button reads "Maybe later". Skip this screen when `!pushSupported()`. | `Btn` A + text | `onboarding.wantsReminders` |
     | 16 | `egg` | "Choose your egg". Use `EggGrid`. The gold button reads "This one". | `EggGrid` | `buddy.species` |
     | 17 | `proof` | **Only for `goalType === 'cut'`.** Title "Why I built Macrosaurus". It shows the founder's before/after photo, unmasked (assets `img/founder-before.jpg` and `img/founder-after.jpg`, served from the root because app/ is in .vercelignore; Olly approved showing his face). The photos sit side by side in two notched windows, each with a Silkscreen nameplate (BEFORE, AFTER) and the scale reading under it (99 kg, 82 kg). Under them, in the buddy dialogue box with its tail pointing at the after photo and the nameplate "Olly, founder", in Olly's words: "I went from 99 kg to 82 kg in about six months, with two kids, a busy job and keeping my social commitments. I built Macrosaurus along the way, testing it on myself to make sure it worked." (About 0.65 kg a week, inside the 1 kg-a-week line below.) Under that, a 12px line: "Olly made Macrosaurus. Results vary from person to person." Gold button "Continue". Later customer quotes go in `ONBOARDING_QUOTES` and show as `Row`s under the founder card. | `img`, `Row` | — |
     | 18 | `premium` | Paid comes first, and Free is still allowed. Title "Start your plan to {goal phrase}", with "Because you want to {why phrase}." under it. Then a small `Hero` labelled "Your plan" (kcal, plus the date line). Then a two-option plan picker: Yearly `PRICE_ANNUAL_LABEL` ("£3.33 a month · save 33%", preselected) and Monthly `PRICE_MONTHLY_LABEL`. The selected plan gets a `--cursor` ring, never gold. Then two `PREMIUM_PERKS` rows. The gold button reads "Start Premium" and records `planChoice`; checkout runs after the account exists (change 3). The small print reads "7 days free, then £39.99 a year. Cancel anytime in Settings." (worded for monthly when monthly is picked): full-price checkout carries the 7-day Stripe trial. The text button reads "Continue with Free" and goes to 18b if the offer has never been shown, else to 19. | `PremiumFrame`, `Hero` | `onboarding.planChoice` = `annual` / `monthly` |
     | 18b | `offer` | Shown **once per account, ever**, only after "Continue with Free". The buddy says: "Before you go: because you've just built your plan, your **first year is £29.99** instead of £39.99. That price is here for the next 48 hours." Then a `Hero` with £29.99 and £39.99 struck through. Then a live countdown from the real server window (`OFFER_HOURS`), and "Renews at £39.99 a year after that." The gold button reads "Claim £29.99 first year" (`planChoice = 'offer'`). The text button reads "No thanks, start free" (`planChoice = 'free'`). | `Dialogue`, `Hero` | `onboarding.offerShownAt` |
     | 19 | `account` | `Auth` in a new `mode='save'`. Title "Save your plan", line "So it's here tomorrow, on any device. Your plan, egg and answers come with you." It shows email plus a single password field (no confirm field; it has a show/hide toggle instead) and keeps every existing check. The button reads "Create an account", with no log in link: an email that already has an account moves to log in by itself. | `Auth` | — |

   - Phrases: put `GOAL_PHRASE` (`cut` → "lose fat", `gain` → "build muscle", `maintain` → "eat
     better") and `WHY_PHRASE` (one per `why` key, for example `confident` → "feel confident in your
     body") in one constant next to `ACTIVITY`.
   - Back arrow on every screen except 1 and 12. Back from 13 goes to 11 (or 9), skipping `working`.
   - Layout, from the mockup critique and the DESIGN.md page rules (added 4 Dec on `claude/nifty-planck-83qjjv`):
     - Every buddy line is at most two lines.
     - No intro line where the title already says it (age, weight).
     - Every choice that changes the plan shows the number it would give before it is picked (activity, pace, Premium).
     - Choice screens anchor the `Menu` (or the `Dialogue` holding it) to the bottom of the screen, in thumb reach. The title stays at the top.
     - The step meter is four phase tracks (Your goal 1–4 · About you 5–11 · Your plan 12–13 · Start 14–19), each filling within its phase, with the phase name on the right. This replaces one segment per screen and the "n of N" count, so the flow does not read as a 19-field form.
     - Gold appears once: the selected egg and any selected state use a `--cursor` ring on `--sunk`, never gold.
     - Silkscreen only for kcal, grams and weight figures. Age and height use Plex, and units (st, lb, kg, cm) are always Plex beside the figure.
     - Screens with no footer keep 20px of bottom padding so a `Menu` never touches the edge.
   - Preserve: sentence case, 24/700 titles, no uppercase eyebrow, one gold button, Silkscreen only on
     the kcal figure and the gram numbers.
   - Verify: walking `?demo&onboard` shows the 19 screens in order (fewer when the conditional ones are
     skipped). Every choice screen moves on with one tap. No screen asks two things.

2. `app/src/app.jsx` render gate (`:23898-23916`).
   - Change: when `!session` **and** this device has no account history (no `ms_onboarding_draft_v1`
     with `done`, no last-user marker), render `<Onboarding onLogin={() => showAuth('login')} />`
     instead of `<Auth />`. `Auth` still shows for login, password reset and recovery. When a session
     exists and `!db.profile || db.profile.weightKg == null`, render `Onboarding` starting at screen 1.
     This replaces both `EggPickerOnboarding` and the essentials `Wizard` on that path. In that case
     screen 19 is skipped, because the account already exists.
   - Preserve:
     - `needsSetup` / `fresh` still go to `Wizard`.
     - `BuddyUpgradeOnboarding` is unchanged.
     - Accounts with logs or a named buddy still skip first run.
   - Verify:
     - A signed-out first visit opens on "What's your goal?".
     - "I already have an account" opens the login form.

3. `app/src/app.jsx`: apply the draft once a session exists.
   - Change: in the effect that runs after `db` loads, if `ms_onboarding_draft_v1` holds a finished
     draft (`step >= account`) and `db.profile` has no weight:
     1. Call `saveProfile(draftProfile, true)`.
     2. Write `buddy.species`, `buddy.hatched = false`, `onboarding.eggPicked = true`,
        `profile.newToTracking`, `profile.lessonState`, `profile.why`, `onboarding.committed` and
        `onboarding.wantsReminders`.
     3. Then `pushEnable()` if `wantsReminders` and the permission is `granted`, then
        `openPremium('onboarding')` straight into checkout if `planChoice` is `annual` or `monthly`.
     4. Then delete the draft.

     This also covers email confirmation: the draft waits in `localStorage` until the person comes
     back signed in. `MTRACK('onboarding_complete', { planChoice, committed })`.
   - Preserve: `saveProfile` remains the only profile write. The Premium week effect still starts the
     week by itself once `setupDone`.
   - Verify:
     - Sign up → confirm → open the link → you land on Today with the plan from screen 13.
     - The egg is the one you chose.
     - `profile.why` is set.

3b. `supabase/functions/billing` and the premium-week migration: the onboarding offer window.
   - Change: today `FIRSTYEAR2999` is only honoured in the 48 hours after the Premium week ends, and again at win-back. Add a third window: an `onboard_offer_at` column on `premium_trials`, set once by a new `start_onboarding_offer()` RPC (a no-op if already set), and honoured by billing for `OFFER_HOURS`. Extend `premiumWeekState` so `offerEnds` also covers this window, so the countdown on 18b, Today and the app bar all read the same real deadline.
   - Preserve: one offer window at a time. A person who saw the onboarding offer still gets the end-of-week and win-back windows. The price is genuinely lower inside a window and genuinely unavailable outside it, so the countdown is never fake.
   - Verify: `tests/premium-week.test.js` covers the new window and its expiry.

4. `app/src/app.jsx`: `ONBOARDING_QUOTES = []`.
   - Change: add the constant with the shape `{ goal, quote, name, age, result }` and a comment above
     it: "Real users only, with written consent. Never invent or edit an entry. Screen 17 hides itself
     while this list has nothing for the person's goal."
   - Verify: with the list empty, screen 17 never shows.

5. `app/src/app.jsx`: let the buddy repeat the why.
   - Change: the post-setup welcome and the first check-in `Dialogue` line can append ", so you can
     {WHY_PHRASE}" when `profile.why` is set. Only those two places.
   - Verify: the welcome line reads naturally both with and without a why.

6. `tests/onboarding-flow.test.js` (new).
   - Cover:
     - the screen sequence for cut, gain and maintain
     - draft round-trip through `localStorage`
     - `deriveProfile` / `projectGoal` give the same numbers as `Wizard` for the same inputs
     - screen 17 is skipped when `ONBOARDING_QUOTES` is empty
     - applying the draft calls `saveProfile` exactly once

## Scope

- Inherit: every new account, signed out or signed in without a profile. `?demo&onboard` walks it.
- Verify:
  - `Wizard` (Body details → Full setup, fresh start) still renders and saves the same numbers, now
    through the shared helpers.
  - `tests/fresh-start.test.js` and `tests/first-week.test.js` still pass.
  - The Premium week still starts once.
- Exclude:
  - removing the free tier or the Premium week
  - billing changes beyond the onboarding offer window (3b)
  - `BuddyUpgradeOnboarding`
  - the `Auth` login and reset modes
  - `Wizard`'s own layout
  - eating style (stays `balanced`; the buddy offers it later, as body fat is offered now)
  - a name field

## Validation

- Product:
  - A new person goes from cold open to a saved account with a plan that matches what they entered,
    without being asked to sign in before screen 19.
  - Drop-off can be read per screen from the `onboarding_step` events.
- Interface:
  - Paper and dark themes, at 360×740 and 430×932.
  - Long `why` and goal phrases wrap inside the `Dialogue`.
  - Both units (st/lb, ft/in).
  - The maintain path skips screens 10 and 11.
  - A goal weight on the wrong side of the current weight drops the date line, using the existing rule.
  - `prefers-reduced-motion` on screen 12.
  - Push unsupported (iOS Safari outside a home-screen app) skips screen 15.
  - Reload mid-flow resumes on the same screen.
  - Back works on every screen it should.
- System:
  - No new choice-card, meter or button component.
  - `Wizard` and `Onboarding` share `deriveProfile` / `projectGoal` / `EggGrid`.
  - Gold appears once per screen.
  - No text in fill colours on paper.
- Repository: `npm test` → all suites pass, including `tests/onboarding-flow.test.js`.

## Stop conditions

- Stop if Supabase sign-up without a confirmed session cannot be paired back to the local draft on this
  device (for example, the confirmation link opens a different browser). In that case, ask whether to
  hold the draft server-side.
- The owner chose paid-first with Free still allowed (4 Dec). Stop if that changes to a hard paywall.
- Before shipping the founder screen, keep signed, dated proof that the photos are genuine and unedited apart from the face cover (ASA/CAP treats before/after photos as testimonials). If a timeframe is ever added to the caption, keep the implied rate at about 1 kg a week or slower.
- Stop before adding any entry to `ONBOARDING_QUOTES` that is not a real, consented user quote.
- Stop if moving `Auth` behind onboarding breaks the password-recovery or email-confirmation redirect,
  which both land on `window.location.origin`.

## Design documentation

- After acceptance and validation, add one row to `DESIGN.md` → Components: "`Onboarding`: one
  question per screen. Choices are a `Menu` and move on with one tap; numbers are a `Field` with a
  native keypad. The buddy speaks through `Dialogue`. The account is created last." Also add one line
  under Content budget: "Onboarding never shows feature slides or invented social proof."
