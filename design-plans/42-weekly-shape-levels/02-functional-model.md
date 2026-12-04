# 42 · Weekly shape v3: set days and flex days

How the market's balancing apps work, and what we take from each.

| App | Model | Taken |
|---|---|---|
| MacroFactor (coached) | "Shift calories": pick high days, the app sizes a modest shift | Presets and named levels with sensible sizes |
| MacroFactor (collaborative) | Weekly budget locked; raise one day and the other days drop | The week's total is the fixed anchor ("always") |
| Carbon calorie planner | Raise a day, the unlocked days share it evenly; lock days; LBM floor | Flex days share evenly; "Keep steady" = lock; floor stops a change |
| Avatar | High days plus a coupled slider: higher highs make lower lows | Rejected: one slider hides who pays |
| Lose It | Premium calorie schedule, higher and lower days | Nothing new |

## The model

1. The week's total never changes.
2. A day you set (high, very high, low, very low) is fixed at its amount. Fine-tune it in 50 kcal steps.
3. Every other day flexes: it shares the difference evenly. Set a high and a low that cancel, and
   the flex days stay at your usual day.
4. A normal day can be kept steady (Carbon's lock): it stops flexing.
5. No day goes below 1,500 kcal. A level, step or lock that would break that, or leave no day to
   flex, is dimmed with the reason under it. It is never capped after the fact.
6. Every change shows "Saturday is very high · Undo". There is no confirm dialog.
7. "Follow my training" is a preset: training days up, rest days flex.

## Engine change this implies

Today low days pay for high days by weight, up to a cap. The new rule is simpler, and it is the
rule the competitors use: set days are fixed, and flex days absorb the rest. Default sizes are
high +15%, very high +30%, low −15% and very low −30%. Per-day fine-tuning is stored as
`adj: {weekday: kcal}` and locks as `keep: {weekday: true}`. Both go into the dated plan history, so
eaten days stay fixed.

## Built

- Engine: `flexWeek` in `app/engine.js` (`cyclingWeek` with `config.flex`). Plans saved before flex
  read through the old path unchanged.
- Screen: the day editor is always open. It has five priced levels, dims a level the floor rules
  out (with the reason under it), fine-tunes a set day in 50 kcal steps and keeps a normal day
  steady. There is an "always" tag on the week's total and an Undo bar after every change. The
  global size steppers only show for a plan saved before flex.
- Tests: `tests/flex-week.test.js`. Screens: `after-v3.png`, `after-v3-kept.png`.
