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
