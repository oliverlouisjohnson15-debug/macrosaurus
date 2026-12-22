# Build plan

Branch only. Each step ends with every test passing and its own commit. No merge without the owner's go-ahead.

## Step 1. Weights (`app/training.js`), before any UI

- **Bug, live now:** `toMachine` rounds to 1 decimal. 11.25 shows as 11.3 and saves as 11.3; 22.5 loaded per
  side comes back as 22.6. Round to 2 decimals. Test: show then save returns the same weight for every step.
- `nextWeight(kg, dir, spec, history)`: one step, or a nearer weight already used on that machine, so a stack
  that reads 7, 12, 17 works. Never below one step.
- `repsNeeded(kg, next, hi)`: reps at this weight that make the next one doable at the bottom of the range
  (Epley), at least the top of the range, at most 8 over it. A big jump asks for more reps first.
- Going up is offered only when every set is in range and the first set meets `repsNeeded`.
  Author styles that go to failure keep their own rule.
- `roundToIncrement` takes the spec, so warm-ups land on weights the machine has.
- Steps: add 2 and "Other" (any number above 0) to `STEPS`. Saved specs already hold any number: no migration.
- Pin machines: whole numbers, no plates line, no estimated max.

## Step 2. Moving around (`train-session.jsx`)

- `focus` is only the page on screen. Hopping writes nothing and adds no undo step.
- `firstOpen(items)` after a lift ends. Pairs come first: A, B, rest, A, B.
- "Any more reps in you?" waits on the lift it is about if you hop away, and is asked again on return.
- Swapping part-way keeps the sets done on the old lift and gives the rest to the new one.
- Undo goes back to the lift it changed, not the one on screen. It must cover: set, warm-up, correction,
  swap, later, skip, pair, set count, short on time, finish.
- Coming back after closing the app opens the same lift with the rest timer right (stored as an end time).

## Step 3. The page

Stage (dinosaur, clock or target) → tabs → name → sets → note → one button. New parts: `LogStage`, `LiftTabs`,
`LogPage`, `LogLine`, `WeightSheet`, `LiftSheet`. `RepPad` stays for "tap the reps". `SetStack` and
`WeightDial` leave the session.

- One gold button, always in the same place: Write in, Warm-up done, Back to X, or Close the book.
- The set takes one press per second, so a double tap logs once.
- More than 7 lifts: tabs scroll, 48px each, the open one kept in view. More than 4 sets: the list scrolls.
- 320 × 560: the stage shrinks to 110px and drops the dinosaur, never the clock.
- Reduced motion: the dinosaur jumps between places instead of walking.
- Sheets: Weight; the lift (cue, best, history, set-up, rest); More; Can't do this one; All lifts; Find.

## Step 4. Every job the current session does, and where it goes

| Today | New place |
|---|---|
| Swap, skip, do later | Can't do this one? |
| Add a lift, short on time, finish | All lifts |
| How to do it, history, set-up, rest | Tap the lift's name |
| Pair, set count, drop set or failure, which machine, session note, log warm-ups, reorder | More for this lift |
| Sets and reps for the whole programme | Programme, and a row in More |
| Units and steps | Tap the weight |
| Rest timer off | The rest row, all the way down |
| Note for this lift | The line under the sets |
| Plan's either/or choice, which machine (first time) | The page asks before set 1, in place of the button |
| Readiness, missing kit, deload week | One line in the speech window. A choice goes in place of the button |
| Technique for the last set, back-off sets, optional sets | "Stop 2 short" text becomes "Drop set", "Lighter set", "Optional" |
| Bodyweight lifts | "BW × 9". Tap to add or take off weight |
| No weight known | Button reads "Set the weight" and opens the sheet |
| Session without a plan | Opens on Find. Same page after that |
| Editing an old session | Same page, no clock, button reads "Change to" |

## Step 5. Logbook functions and the Train page

- **Notes** use `exerciseNotes` on the session, which already saves and syncs. New: show the last one, in grey.
- **Flip back**: up to the last 3 sessions of this lift, by date when it was not exactly last week.
- **Next week** on the finish page uses the same rule as the engine, so it cannot promise a different weight.
- **Level 3 weeks**: use the existing stall checks, not a second rule. A swap chosen here changes the plan from
  next week and has Undo.
- Train page: day tabs, the page, last week and before, short on time, one button. A finished session stays
  open to correct. Programme opens the block map from design 50 unchanged.

## Step 6. The dinosaur

- Uses the person's own species, colours and stage. Eggs sit and wobble; no walk.
- Four male species (doux, mort, tard, vita) have 5 of 25 animations. Walking falls back to standing still at
  each spot. Check with the existing "has this animation" helper, never a broken image.
- Drawn at whole pixel sizes only.

## Step 7. Rest alerts

- **Bug, live now:** `restAlert` stops early when sound is off, so the "Rest over" notification never comes.
  Sound off must mute the sound only.
- Known limit: an iPhone with the screen locked may show it late or not at all.

## Step 8. Tests

- 8 tests fail on this branch from the labelling work (render ×2, session-logging ×2, train-buttons,
  train-resume ×3). For each: keep what it protects, update only the wording it pins, say why.
- New `tests/train-logbook.test.js`: port the canvas's 30 scenario checks to the real screen.
- New weight tests: steps 1, 1.25, 2, 2.5, 5, other; lb; pin; per side; 7-12-17 stack.
- Replay a real session on a **read-only copy** of the owner's account, outside the repo. Nothing written back.
- Look at every screen at 390 and 320 wide, light and dark. 44px targets, 4.5:1 text, spoken names with values.

## Step 9. Finish

`DESIGN.md` Page rules, section 9 rewritten for this. `node build.mjs`, commit `index.html` and `sw.js`, push.
Then the owner tries the preview, and says when to merge.

## Not in this build

Lock-screen timers, watch apps, barbell plate stock per gym, sharing pages, exporting the book.
The machine photo keeps working as it does now; it has not been tested on a real gym photo yet.
