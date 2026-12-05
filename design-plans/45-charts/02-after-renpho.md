# 45 · Charts, round 2: the weight chart, after Renpho

The user sent four screens of Renpho's weight detail ("renpho does a really good job"). What it does,
and what we took:

| Renpho | Taken |
|---|---|
| W · M · 3M · Y · All | Ranges are now **1W · 1M · 3M · 1Y · All** (6M dropped; 1W added), still priced |
| One point per week at 3M, per month at Y | `bucketPoints`: 1W and 1M plot each weigh-in on the trend; 3M plots weekly averages, 1Y monthly, All whichever fits |
| ‹ Aug–Nov 2026 › steps back a period | ‹ › beside the period: "past 3 months", then "9 Jun – 6 Sept" |
| The start and end figures, and the peak, written on the line | Callouts at the ends, and the high and low when they are elsewhere |
| A right-hand axis on round numbers | `niceTicks`: 80, 85, 90 on the right |
| Weekly rate, Trends, Highest, Lowest tiles | Four `--sunk` tiles: a week (trend pace), change, highest and lowest weigh-in, with their dates |
| Day names for a week, months for longer | X labels follow the range: days, dates a week apart, months, then years |
| "Above Avg." BMI band | **Not taken**: a body-size verdict, which the words rule (neutral, never scolds) rules out |

Removed from the plot to get Renpho's calm: the plan line, the forecast and its tinted half, and the
"now" rule. The hero above the chart already says the plan and the date in words.

Kept: the tap-to-read strip (a week reads "Week of 5 Oct, 86.7 kg average, 6 weigh-ins, −3.3 kg
since then"), the goal line when it is near, check-in notches, and Premium's weekly cells.

`?demo&year` loads a year of weigh-ins so these views have something to draw.
Screenshots: `weight-1w.png`, `weight-3m.png`, `weight-1y.png`, `weight-stepped-back.png`.
