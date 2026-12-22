# 51 · Train, the logbook

**Status: designed, not built.** Canvas: "Train, the logbook" (private to the owner).
Replaces the look of design 50. Keeps its engine work: one name per lift, the machine photo, short on time.

The ask: a bodybuilder's logbook remade as a GBA game. Clean, clear, controlled. Easy to hop between lifts,
right for weights that do not go up in 2.5s, and everything a paper logbook does should be usable.

## The idea

A paper logbook works because last week sits beside today and you fill in one line. So **the line is the
input**. The page is one lift: last week on the left, today on the right, a note under it.

## What paper logbooks do, and what we take

Sources were read as search summaries, not full pages.

| Habit | From | Here |
|---|---|---|
| Weight × reps and a short note | [Yates-style logs](https://www.gymnoteplus.com/blog/dorian-yates-training-log) | The line, and a note under it that comes back next week |
| Last time beside today | [log templates](https://liftlygym.com/blog/workout-log-template) | Two columns. Tap "Last week" to flip further back |
| Beat it or lose the lift | [DC training](https://tigerfitness.com/blogs/workouts/doggcrapp-training-101-guide) | "9 last week. Get 10." After 3 level sessions, offer a swap. Never forced |
| Only working sets written | DC training | Warm-ups are one tap and are not kept |
| Big jumps need more reps first | [double progression](https://alphaprogression.com/en/glossary/double-progression) | The next weight is offered once your reps can carry it |

## Decisions

1. **The line, not rep keys.** It opens on the likely number, so an expected set is one tap: "Write in 22.5 × 9".
   One rep out is two taps. Any other number: tap the reps, then the number, also two.
   Measured on the canvas, 17 sets and 3 warm-ups: rep keys 20 taps on any day; the line 29 on a good day
   where most sets beat last week, 33 on an off day. The line costs about one tap every two sets. It buys the
   logbook, a button that says exactly what will be saved, and no strip of numbers on screen.
2. **The dinosaur walks your rest** (recommended, owner to confirm). It reaches the flag as rest ends. No lifting.
   Others drawn: keeps the logbook, just watches, only when you win.
3. **Hopping never changes the plan.** Tabs, swipe or All lifts only turn the page. Rest keeps running.
4. **After a lift ends, go to the first unfinished lift**, so going ahead never loses the one you left.
5. **Dotted underline means tap me**: weight, reps, Last week, and the line under the lift's name.

Read `01-build.md` for the build and `02-sweep.md` for what the last sweep found.
