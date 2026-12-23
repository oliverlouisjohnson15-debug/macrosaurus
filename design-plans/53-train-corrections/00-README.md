# Train, put right

The ask, after a first real week with the logbook (51): the timer had gone, the page kept offering the
next day's session, personal bests passed unnoticed, sets felt open ended, and lifts were hard to reorder.

## What was wrong

1. **A day ahead, no timer, no bests, no dinosaur: one fault.** Opening a session and changing anything wrote
   a log with nothing ticked. Eight hours later that empty log counted as done, so Train offered the next
   session, and opening the right one used the "Editing yesterday" page, which has none of the live parts.
2. **Extra rows.** Swapping a lift replaces its sets. The sync kept the old ones, because the other copy still
   had them, so three sets became six.
3. **Three ways to add a set, none to see the plan.** "Do one more set" was the first thing under a finished lift.

## What it does now

- `Training.sessionState`: `open`, `left`, `draft`, `done`. A draft is not done. A session left under half way
  stays yours for three days. One finished today stays on the page today, with the next one named.
- A log keeps `gone`, the ids of rows taken out, and the merge honours it. A set ticked since is never dropped.
- The page: rest on the stage, session time in the header, "Set 2 of 3", one minus and plus, a gold stage for a
  new best, the dinosaur's second line, and grips in All lifts.

## Contrast

Asked for next: more contrast, easier to read. Measured first. The page, the steppers and the paper were within
1.1 to 1.2:1 of each other, second-tier text was 5:1, and nothing marked the row you were on.

- A live session has the purple bar the rest of the app has, and the desk is a shade deeper than the page.
- Second-tier text went from 5:1 to over 7:1, and ruled lines, the margin and the tab meters are darker.
- The row you are on is tinted, its number and steppers solid purple. The set count pair is outlined.
- Every word on the home page, the live page and the Change and Weight sheets measured 6.7:1 or better, in both
  themes. `tests/train-corrections.test.js` holds the main ink and ground pairs at 6.5:1.
