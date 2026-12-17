# 48 · 01 — What was built

Built from the model in `00-README.md`. Every person makes an account: the user decided against
guest mode, which was built first and then removed. Signing up is one email field with an emailed
link and no password. There is no Google sign-in.

## The flow

`goal → why → sex → age → height → weight → activity → working → plan → egg → account → (link) → Today`

- The progress bar has three phases: Your goal, About you, Your plan. The account step is part of Your plan.
- **The plan screen** sets everything that used to need its own screen:
  - Goal weight:
    - "Add a goal weight" starts 10% below today's weight to lose fat, or 5% above to build muscle.
    - A stepper then moves it in 1 lb steps in st/lb and 0.5 kg steps in kg.
    - A step that would cross today's weight, or go under 30 kg, is dimmed and disabled.
    - "No goal weight" drops it.
  - Pace: a priced Gentle / Steady / Faster Seg.
  - Both are left off for maintain.
  - The date in the hero follows the goal and the pace, and stays floor-honest.
  - A gold **Start my plan** button.
- **The egg**, then **Save your plan**:
  - One email field with a typo check.
  - "Email me a link" calls `signInWithOtp` with `shouldCreateUser: true`, carrying the finished draft as user metadata. The plan therefore opens wherever the link is tapped.
  - An email that already has an account simply gets a sign-in link, and its plan is untouched.
  - The screen also has "I already have an account" and the Terms, Privacy and health lines.
- **Waiting for the link.** The screen shows where the link went, with "Wrong email? Change it" and "Send it again".
  - Where it went is kept in the draft (`sentTo`), so a reload after visiting the mail app still says "sent".
  - A resend within a minute says so instead of silently doing nothing.
- **Signed in with no plan** (an older account), the same Onboarding runs without the account screen and ends in `applyOnboarding`.
- Removed screens: fit, familiarity, target, pace, commit, not yet, reminders, founder proof, Premium and the 48-hour offer.
  - A draft saved on any of them resumes on the plan if its answers are in, or else at the goal.
  - `newbie` now defaults to true. `applyOnboarding` reads `dr.newbie !== false`.
- **Log in** gains "Email me a sign-in link instead": `signInWithOtp` with `shouldCreateUser: false`.
- The founder story moved to You: "Why Olly built Macrosaurus" (`FounderStory`).
- The checklist's banked first item reads "Made your plan".

## UX audit (WCAG 2.2 AA with axe-core, Nielsen's heuristics, the Page rules)

Every screen was walked in the real build at 320×568 and 390×664, light and dark, through to the
link opening Today.

Fixed:
- Each screen change now moves focus to the new screen's heading.
  - Question screens carry a visually hidden h1 with the question.
  - Before this, focus stayed on a button that no longer existed (WCAG 2.4.3 and 1.3.1).
- An empty email said "doesn't look complete" under the button.
  - It now says "Enter your email to get the link." under the field.
  - The field is marked `aria-invalid` and described by the message (WCAG 3.3.1).
- The "sent" state survives a reload.
- A resend says what happened.
- "I already have an account" hides once a link has gone, leaving one job on the screen.
- The typo hint's buttons went from 36 to 44 px tall.
- The welcome card's LET'S GO button went from 41 to 48 px, and its text from 11 to 12 px.

No contrast failures on any onboarding screen in either theme.

Left alone, outside onboarding:
- `maximum-scale=1` in the viewport meta blocks pinch zoom on Android (WCAG 1.4.4). It also stops iOS
  zooming into inputs under 16 px, so removing it needs a pass over input sizes app-wide.
- Today and You have no h1 or main landmark.
- The tab bar's accessible names don't contain their visible words (WCAG 2.5.3).

## Supabase

- Check the **Magic Link** and **Confirm signup** email templates. A new person gets one of them as
  their first email from Macrosaurus, so it should read as "open your plan".
- **Redirect URLs** must include app.macrosaurus.com (already true for the old confirmation links).

## Checked

- `npm test`: 1984 pass.
  - `tests/onboarding-flow.test.js` was rewritten for the new flow.
  - `tests/email-link.test.js` is new. It covers:
    - the link calls and their refusals;
    - the account screen, and that the egg leads to it;
    - focus moving to the heading;
    - the empty-email message, and the sent state after a reload;
    - the stepper, by real taps.
- Playwright walked the real build with Supabase mocked, from the goal to a sent link, then opened
  the app from the link: the plan was applied and Today opened. There were no console errors.

Screens: `after-plan.png`, `after-account.png`, `after-account-sent.png`.
