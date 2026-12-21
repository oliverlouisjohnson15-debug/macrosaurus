# Round 8: before we build

Canvas page: "Round 8 · Before we build". Boards:
- `R8Map`: the two decisions, day one, where everything older goes, and the box when things go wrong.
- `R8First`: day one in the valley. Press Play and answer through to your first log.
- `R8Chompers`: tap Chompers to see growth and field notes.

The box (rounds 4 and 5) and the valley (round 7) are the product now, so nothing else needs adding.
What's left is making the app you already have agree with them.

## Two decisions for the user

### 1. Free logging runs on AI now

**Today:** a free account gets 10 AI reads a month (`FREE_AI_MONTHLY`, `app_config.free_ai_monthly`).
In the box, saying or typing a meal is how you log, so a free user would run out within four days.

**Proposal:**
- The box matches what you say against your usuals, saved foods and `foods-uk.json` before it calls
  AI.
- Taps, barcodes and those matches are free and unlimited.
- Photos, and sentences it can't match, are AI reads: 3 a day free, unlimited on Premium.
- Premium becomes Chompers planning ahead: tell it your plans, the check-in's reasons, block reviews
  and the fridge.
- The valley is never behind Premium.

**To decide:** the free allowance, and whether to make it daily instead of monthly.

### 2. The streak and the valley disagree

**Today:** one streak (food, weigh-in or session; app.jsx ~4130) does four jobs:
- the streak count,
- Chompers' growth (`buddyStageIndex(streak)`, `BUDDY_STAGES`),
- the trophies,
- the push that guards it.

It drops to zero after a missed day unless a monthly freeze covers it. The valley never takes
anything away. Two clocks that disagree feel like a punishment.

**Proposal:**
- The streak leaves the screen, and the water shows this week.
- Chompers grows with **total active days** and never shrinks: Hatchling 1, Younglin 7, Saurling
  30, Veloci 90, Rexosaur 180.
- Stages already reached are kept, as `db.buddy.stage` does now.
- Freezes retire. A diet break or a pause rests the valley, and a skipped day costs nothing.
- Streak records stay in the data.

**To decide:** stretching the stages. On a 30-day streak today, Rexosaur comes in about a month.

## Day one has to end on a log

Half of sign-ups never came back after their first day: 12 of 24 accounts in PREMIUM_GROWTH_PLAN.md.
Onboarding is 19 screens (`onboardingSteps`) and ends on an account form.

First run moves into the box:
1. An egg sits by a dry spring. The questions are the same and come one at a time:
   - "What are you after?"
   - weight, with the stepper from round 5's weigh-in
   - the rest of "About you"
   - "Here's your plan".
2. The egg hatches (the `wave` strip and a cracked shell). Chompers asks about your last meal.
3. That first log starts the spring. Chompers then says what tomorrow brings ("log tomorrow and
   it becomes a pool") and when it will ask ("Tomorrow at 08:00, I'll ask about breakfast").
4. The account comes after the first log ("Keep your valley"). Log in is in the bar from the start.

It keeps the same draft (`saveOnboardingDraft`) and the same plan maths. The phase meter becomes
four parts: Your goal, About you, Your plan, Hatched. The Premium week starts at setup as now, and
Chompers mentions it once.

This changes round 7's water: **0 days is a dry spring and 1 is a trickle**, so the first log
visibly does something.

## Where everything older goes

| In the app now | After the overhaul |
|---|---|
| Battle, bosses, amber, Shop | Off the screen (round 3). Saved data stays readable. |
| Streak count and freezes | The water. Freezes retire. |
| Growth stages | Grow with total active days, shown in Chompers' profile. Stages reached are kept. |
| Bond hearts | Retire. Growth already says how long you've been at it. |
| Trophies and badges | Field notes in the profile: what lives in your valley and when it came, plus the trophies that still mean something (It Hatched, Four Weeks Deep, Fully Grown, Founding Saur, Patron Saur). Fight trophies retire. |
| Scenes (Dawn Flats and others) | The valley is the one scene. The clock changes it. |
| Outfits | Stay, worn by Chompers, chosen in the profile. |
| Onboarding's 19 screens | First run in the box. |
| Premium week and the free taste | A "free once" tag on the box's answer. The day 8 recap is Chompers' line. |
| Reminders | The box's question, in the same words, at the time you log. |

Nothing is deleted from anyone's data. Retired features stop showing and their records stay
readable.

## Tap Chompers: the profile

This replaces the Play sheet's Buddy, Battle and Shop tabs. From top to bottom:
- The valley strip, with Chompers cheering.
- The name and stage, with a growth meter: "34 active days · Veloci at 90", and one line: "Grows
  with every log, weigh-in and session, and never shrinks."
- **Field notes:** the stream's state, Vita moving in, each green layer with its day and date,
  kept trophies, the hatch date, and the next thing to come, shown pale.
- Outfits, and Words I know (round 6, idea 4).

## When it goes wrong, it's still the box

- **Offline:** your usual meal is still one tap, and anything you say is read when you're back.
- **Not sure:** one follow-up with two priced answers ("Small or large flat white?").
- **Out of free photo reads:** type it instead, or see Premium.
- **On a diet break or pause:** "The valley's resting, so a skipped day costs nothing."

## Build order change

These go before 06's step 1, because they decide what the shared parts read:
1. Growth on total active days, and the streak off the screen (engine and tests).
2. The local-first match in the box's parse, and the free allowance (once decided).
3. First run in the box.
4. Chompers' profile, which replaces the Play sheet.

The rest follows 06 and 07.
