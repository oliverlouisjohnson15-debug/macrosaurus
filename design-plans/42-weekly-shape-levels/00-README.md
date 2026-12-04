# 42 · Weekly shape: every day at its own level

Written against: `2084bfe` (branch `claude/nifty-planck-83qjjv`). Research: `research.md` (deep
research: competitor patterns, UX principles, nutrition evidence). Screens: `before.png`, `after.png`
(390px, `?demo`, preset "Fri high, Sat very high", Saturday picked).

## The ask

> I'd like the ability to individually manage different levels of high and low day. For example you
> might want 2 high days in a week: 1 a bit high, 1 very high.

Today a week has exactly three kinds of day. Every high day gets the same boost (one slider), and
every low day the same depth. "Friday a bit up, Saturday a proper refeed" can't be said.

## What the research says (short version, full report in `research.md`)

- **Nobody does this well.** Apps that balance the week (MacroFactor, Carbon, Lose It, Avatar) have
  one size of "high". Apps with several named day types (Cronometer, Eat This Much, MyFitnessPal) don't
  balance the week. Named multi-level days that also balance the week is an open gap, and users ask for
  it ("High, Medium and Low calorie days" threads).
- **Named discrete levels beat sliders on touch** (NN/g, Apple HIG). Five segments is the iPhone
  maximum and fits at about 70px each on 390px.
- **Automation surprise is the main risk.** A day you never touched moves to pay for one you did.
  The fix is feedback in place: a figure on each day the app moved, plus one sentence on who pays.
- **Evidence on sizes is convention, not trials.** High is about +10–15%. Very high is a refeed:
  about maintenance, which is +25–35% from a typical cut. Low is about −10–25%. Fat loss is the same
  at a matched weekly total, so we sell fit and comfort, not metabolism. Protein holds on every day,
  and the floor still applies everywhere.
- **Wording is safety.** Neutral levels (high / low), never "cheat", "earned" or "make up for".

## Decision (built in this branch)

### Model: five levels, the lists stay the source of truth

| Level | Name | Size |
|---|---|---|
| +2 | Very high | `bigPct`, default 2 × the high boost, max +50%, never below a high day |
| +1 | High | `deltaPct` (unchanged, default +15%) |
| 0 | Normal | absorbs the balance only when there are no low days (unchanged) |
| −1 | Low | pays up to `lowPct` (unchanged) |
| −2 | Very low | pays **twice a low day's share**, up to 2 × the low cap (max −40%) |

- `highDays` / `lowDays` still say which way a day leans, so everything that only asks "is this a
  high day?" (Today, the weight chart, check-in, training match, history) is untouched.
- `levels: { weekday: 2 | -2 }` only says "this leaning day leans twice as far". A level left on a
  day that has since gone normal means nothing (`Engine.cyclingLevel`). Plans saved before this read
  byte-for-byte as they did, and the whole old suite passes unchanged.
- Payers are filled in proportion to weight, each up to its own cap, and a payer that tops out hands
  the rest to the others (`fillPayers`). With equal weights this reduces exactly to the old
  `min(owed / n, cap, room)`. What still can't be covered shrinks every high day by the same
  proportion, so the week always nets to base and nothing goes through the floor.
- Levels and `bigPct` are part of the dated plan history (`pendingCyclingChange`, store migration),
  so a day already eaten keeps the size it ran at.

### Screen: Weekly shape

1. **Presets are drawn, not named.** Each card carries a 7-bar thumbnail (Mon→Sun), worked out from
   the same maths and today's sizes. New presets: *One big Saturday* and *Fri high, Sat very high*.
2. **Every tile is a bar.** Its height is the day against the rest of the row. Under the number is its
   level in words (`v high`, `high`, `low`, `v low`), never colour alone. A normal day the rhythm
   moved shows its share (`−201`): that is the automatic part, named in place.
3. **Picking a day prices every step.** The day sheet's segmented control has five options, each
   showing what that weekday would move by (`Very high +671`). You choose a number, not a word to
   guess at.
4. **Each high day has its own size.** *Very-high-day boost* gets its own slider when a very-high day
   exists, with the refeed rule of thumb as the hint. Very low days say how far they go.
5. **The who-pays sentence names each figure** when days move by different amounts ("Friday 335 and
   Saturday 671 kcal up: they are paid for by every other day, 201 kcal each.").
6. Today's breakdown says *Very high day* / *Very low day*. The settings row says
   `Fri high +15% · Sat very high +30%`.

Trips (declared windows) keep their own big-day mechanism and are unchanged.

## Proposed next (not built): the full revamp

The research points further. Each item below stands alone.

1. **One weekday chart as the hero.** Replace the dated tile row with a 7-column chart of *your usual
   week* (Mon→Sun, the rhythm itself). Five tap bands per column (44px each), a dashed line at your
   usual day, and the week total pinned under it ("14,945 kcal · same as an even week"). The dated
   forecast (eaten days, evening out, trips) moves to a compact "This week as it stands" strip below.
   Two separate questions, two separate views.
2. **Drag a bar to a level** (snaps), as an addition to tapping. WCAG 2.5.7 means tap must stay.
3. **Disable a level that would breach the floor**, with the reason inline ("Other days would drop
   below 1,500 kcal"), rather than capping after the fact.
4. **Undo, not confirm.** Every tap shows "Saturday very high · Undo". A preset applied over custom
   edits previews first.
5. **"Custom (from Fri high, Sat very high)"**, so the way back to the template is one tap.
6. **Match my training, by session size.** The block knows each session's sets: the biggest session
   (legs) → very high, other training days → high, rest days → low. This is the feature competitors'
   users keep asking for and nobody ships.
7. **Exact kcal for power users** in the day sheet, MacroFactor-collaborative style, stored as a
   custom level.
8. **Measure it.** Adherence and weekly-average accuracy for people with a shape vs matched flat
   weeks. No trial has tested this, so the app can be the evidence.

## Verification

- `npm test`: 1875 pass, 0 fail. New: `tests/day-levels.test.js` covers the engine, helpers, history,
  Today label and screen.
- Rendered at 390px in `?demo` (`after.png`). The one changed assertion: a tile's aria-label now ends
  with its kcal (`tests/low-days.test.js`).
