# 45 · Charts, round 1: what was built

The kit from `00-README.md`, in the app. Rules added to `DESIGN.md` (Components: `ChartStrip`,
`.ms-chart`; Page rules 8). Tests in `tests/charts.test.js`.

| Chart | Where | What changed | Screenshot |
|---|---|---|---|
| Weight (`LineChart`) | Progress hero, check-in | The tooltip box is gone. Tap, drag or arrow keys read a weigh-in into the strip, with "since then" and a heavy-morning note. Weigh-ins are pixel squares, gridlines are hairlines, the legend is folded into the strip | `weight-3m.png` |
| Intake (`IntakeChart`), new | Progress, after the hero | "Am I eating to plan?" This week's days or 4 weekly averages against each day's own target. Unlogged days are gaps; today is pale while it's going; a white square marks a protein hit. Every bar is a button | `intake.png` |
| Lift (`LiftChart`) | Train → an exercise | Bars from zero became a line on a fitted, round-numbered axis. Est. 1RM or volume, priced. The best session is the one gold mark; rotated earlier movements stay grey and off the line. The strip reads the top set, sets, and the change since | `lift.png`, `lift-volume.png` |
| Steps, sleep, readiness (`DayBars`) | Recovery sheets | Each day is a button that reads out in the strip (steps against the goal, sleep score and time asleep). A shaded band shows your usual, the middle half of the 4 weeks before today, once there are 7 days. Days under it are pale and dashed | `steps.png`, `sleep.png` |

Fixed on the way: a night with no sleep stages scored `null`, which `isFinite` passes, so it drew as an
empty bar. It now draws by time asleep and says it had no stages to score.

Not in this round: `BalanceBars` (Energy, Premium) and `CoverageBars` (Train review). The demo account
has under a week of steps and sleep before today, so the usual band doesn't show there; the tests pin it.
