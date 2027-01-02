# First run, tied to the rest

The ask (2027-01-02): pull the overhaul into onboarding, "peak for a January influx", and mainly "UI to tie it
all together". Picture: `first-run.png`. Replaces the look and order in `43-goal-first-onboarding.md`.

## What our own numbers say (Supabase, 2 Jan 2027, admins left out)
| | |
|---|---|
| People with a finished setup | 28 |
| Never logged any food | 14 |
| Logged food, and were active on a later day | 9 of 14 |
| Never logged, and were active on a later day | 4 of 14 |

Small numbers, and people who log may simply be keener. It is still the clearest gap we have: today the first
log comes after about 20 screens, the price and the account. Per-screen drop-off is in PostHog
(`onboarding_step`) and has not been read for this plan.

## What ties it together
1. **One valley.** Every step uses the framing Today uses. It is dry until the first log, then the river runs.
2. **One readout.** The first log counts down in the same panel, in the same place, as Today.
3. **One set of parts.** Same rows, pairs, fields, gold button and type as the tabs.
4. **Setup becomes Today.** Same egg, same river, same number left. Day two offers yesterday's breakfast.
5. **Questions are plain, the reward is playful.** No character talks until something has been logged.

## The order
Goal, why, sex and age, height and weight, activity, pace, plan, **first log**, river, egg, free week, save.
Twelve screens, from about 20. Gone: the reassurance line, "how well do you know macros", the "working it out"
wait, "ready to commit", and the reminder prompt, which moves to Today after the first log.

## Decisions for the owner
- **The price.** The mockup leads with the no-card week every account already gets. The live screen leads with
  a 7-day trial, then a 48-hour offer. Leading with the week may mean fewer paid starts on day one.
- **The founder's photos** are out, and the quote stays.

## Safety, live now and worth fixing first
- Setup accepts ages from 13, but the privacy policy says the app is not for under-18s.
- Setup accepts any goal weight below today's. The mockup stops at BMI 18.5, and holds steady anyone already there.
- Setup offers 0.75 kg a week at any weight. The mockup stops at 1% of bodyweight.

## Build notes
- Keep the local draft. Store the first log in it, and apply it with the plan when the account exists.
- A snapped photo needs AI before there is an account. Needs a small guest allowance, or search only until then.
- "Nothing yet today" skips to the egg and the river stays dry.
- Keep sending `onboarding_step`, and add `onboarding_first_log`. Judge this on the share who log on day one.
- The mockup's sums are a stand-in. Use `E.computeInitialTargets` and `projectGoal`.
