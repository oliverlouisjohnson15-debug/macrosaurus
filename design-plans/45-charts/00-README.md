# 45 · Charts

The ask: "improve the charts in the system so they have much better functionality, a sleeker UI, and
actually add value".

## Audit (5 Dec, demo account)

| Chart | Where | What works | What doesn't |
|---|---|---|---|
| `LineChart`, weight | Progress hero, check-in | Trend over scale, goal and plan lines, forecast tint, tap a point | The tooltip box floats over the line; nothing says "since then"; date labels are free text, not tied to points |
| Exercise est. 1RM | Train, an exercise | Says the change in % | Bars from zero, so 89 → 84 kg looks flat; no axis, no tap, best not marked; one measure only |
| `LiftSpark` | Train, Lifts | Fine as a spark | — keep |
| `DayBars` | Recovery: steps, sleep, readiness | Compact | No values, no tap, no goal except steps, no sense of what is normal for you |
| `BalanceBars` | Energy (Premium) | 28 days against burn or target | Gated in the demo; not reviewed |
| *(none)* | — | — | **Nothing charts intake over time**, the main thing a macro app should show |
| `CoverageBars` | Train review | Sets against landmarks | Out of scope this round |

## What the best apps do

| App | Behaviour | What we take |
|---|---|---|
| MacroFactor | Insights: expenditure over time, trend weight that cuts through daily noise, goal progress; charts customised by range ("the difference in your trend weight between now and 1 month ago") | Trend over scale; a range that says the change before you pick it |
| Happy Scale | Moving-average trend; a prediction you can tap to see how it was worked out | The forecast, labelled with its date and figure, in words |
| Hevy | An exercise graph switchable between heaviest weight, one-rep max, best set volume, session volume and reps; 3 months, a year or all time | Est. 1RM / best set / volume on one lift chart |

Sources: [MacroFactor dashboard help](https://help.macrofactorapp.com/en/articles/22-get-to-know-your-dashboard),
[MacroFactor 1.5.3 notes](https://macrofactor.com/version-1-5-3/),
[Happy Scale on the App Store](https://apps.apple.com/us/app/happy-scale/id532430574),
[Hevy exercise performance](https://www.hevyapp.com/features/exercise-performance/),
[Hevy exercise library help](https://help.hevyapp.com/hc/en-us/articles/35382889578135).

## The model: every chart has the same five parts

1. **A question, then its answer.** The title is the question ("Is my weight going down?"). A pixel
   figure answers it, and one line says what that means against the plan.
2. **A priced control.** Ranges and measures show what they'd give before you pick them, the way
   Progress's ranges already do (`Seg` with `price`).
3. **The plot, fitted to act on.** Lines for things that drift (weight, strength) on a fitted axis.
   Bars for daily amounts against a target, from zero. Targets are dashed lines with their name on them.
   A shaded band shows your own usual (last 4 weeks), so one bad night reads as one bad night.
4. **Tap to read, in the strip.** The `--sunk` strip from the start menu sits at the chart's foot.
   It says what the chart means until you tap; then it reads out the point you tapped, with a cursor
   line on the plot. Nothing floats over the data.
5. **One gold mark.** Only a personal best is gold.

## The four charts (canvas: "Charts · the kit")

1. **Weight**: the same chart, sleeker. The tooltip moves to the strip with "since then", check-in
   ticks sit on the baseline, and the plan line stops at the goal.
2. **Intake**: new. This week's days or the last 4 weeks against the target line. A white square
   marks a protein hit, and today is pale while it's still going. It goes on Food and Progress.
3. **Lift**: a line on a fitted axis, the best starred in gold, and est. 1RM / best set / volume.
4. **Sleep and steps**: values on tap, the step goal, and a band for your usual.

Canvas: https://claude.ai/artifact/XnGaoZic1QUW4nkeRs1GJC (board "Charts · the kit").
