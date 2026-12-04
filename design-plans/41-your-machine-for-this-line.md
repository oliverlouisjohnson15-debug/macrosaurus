# 41 · Your machine for this line: the plan in the author's words, the lift on your gym's kit

Written against: `c29866e` (branch `claude/tender-dirac-hy47zt`).

## The ask

> Every program comes with the normal name, then the first session somebody runs it there is an
> option to enter an exercise that is exactly at their gym. Everyone's gym is different, so they'll
> need to pick exactly what they are doing for progressive overload at their gym.

Two halves:

1. **The normal name.** The plan says what the author wrote ("Hip Dominant Leg Press"), not our
   library's closest match ("Wide-stance leg press"). **Shipped in `c29866e`** for Alberto Nuñez's
   programme (`namesAsWritten`, `Training.lineTitle`). This plan extends it to every programme.
2. **Your exact kit, recorded once.** The first time a line comes up at your gym, you say what you
   are actually using ("Hammer Strength Linear Leg Press, feet high, seat 6"). From then on, that is
   what the line logs, prefills and progresses against at this gym.

## Why this matters for progressive overload

Overload means beating last time on **the same thing**. Two leg presses are not the same thing: the
sled angle, the cam or lever ratio and the sled's own weight all differ. 100 kg on a Hammer Strength
45° is not 100 kg on a Cybex horizontal. Cable stacks are worse, because the pulley ratio (1:1, 2:1,
4:1) changes what the pin number means.

Alpha Progression's own glossary says the same: cable-machine labels are not comparable across
models, so record the setting that lets you reproduce the exercise, with units and machine details.
So the unit of history has to be **the implement**, not the movement name in a plan.

## What we already have (so this is mostly wiring, not new ground)

| Piece | Where | What it does today |
|---|---|---|
| Gym memory | `gym.machines[planId].use` · `atGym` / `applyGym` (`training.js:~2874`) · `rememberAtGym` (`train-core.jsx:150`) | "At this gym, when a plan says X, I use Y." Applied when a session is built; never written into the block |
| "Always at <gym>" | swap scope sheet (`train-session.jsx:~2155`), `SessionPreview` (`train-build.jsx:~1195`) | The **only** way to create a mapping: swap a movement, then choose this option. Nobody is asked up front |
| Branded custom machines | `CustomExercise` (`train-session.jsx:2771`), `splitBrand`, `findDuplicate`, `mergeExercise` | A machine you save keeps `brand` and `variantOf` (its library parent) |
| Machine units | `loadSpecFor` (`training.js:2061`) | kg / lb / pin / plates a side, per machine, per gym |
| Setup notes | `setupFor` (`training.js:~922`) | "Seat 4, back pad 2", per machine at this gym |
| Borrowed numbers | `lastReference` (`training.js:1893`) | A machine with no history of its own shows the parent movement's best, marked as borrowed |
| Habit detection | `suggestGymMachines` | Two sessions with the same swap → offer to remember it |
| Picker | `ExercisePicker` "Your machines for this" | Your saved machines for a movement are listed first |
| Kit step | `KitStep` (`train-build.jsx:1355`), `SlotSheet` | Before week 1, answers general lines ("Incline press") with a kind of kit |

Three gaps stop this from doing what you described:

1. **Nothing asks.** Mapping only happens after a swap. Someone who never swaps logs "Wide-stance
   leg press" forever, and the line's history is a mix of every leg press at every gym they visit.
2. **The memory is keyed by our library id, not the author's line.** Alberto's two different triceps
   lines ("Standing Overhead Tricep Extension" and "Tricep Extension (Cable), on knees") both resolve
   to `overhead_ext_cable`. Map one and you've mapped both. Two plan lines can be two different
   stations at your gym, so the key has to be able to be the **line**.
3. **No gym, no memory.** `currentGym(db)` is null until a gym is saved, and the mapping lives on the
   gym, so a person with no saved gym can't be remembered at all.

## How other apps handle it (and where they stop)

- **Boostcamp** (Alberto's own home): swap any exercise for one workout or all future weeks. The coach's
  alternatives come first, and sets, reps and intensity carry over. Nothing is gym-specific, and no
  question is asked up front.
- **MacroFactor Workouts**: gym profiles with equipment lists, and a different profile per workout.
  Smart substitutions first, then search. Progression for the new exercise starts from the sets you
  log for it going forward.
- **Alpha Progression**: per-gym equipment and weight increments, so suggestions fit what that gym
  has. Explicitly warns that machine loads aren't comparable across models.
- **Hevy**: custom exercises (duplicate a library one, then edit name, equipment and muscles). No
  brand or gym field; the machine goes in the name.
- **StrongLifts**: users have asked for a "replace once or forever" choice, which the app adds as a
  formula to estimate the new weight.

**The gap no one fills:** a plan line that stays in the author's words, bound per gym to the exact
station you use, with history on that station. Macrosaurus already has every storage piece; it just
never asks.

## Recommendation

### The model: three names for one line

| Layer | Example | Used for |
|---|---|---|
| **Author's line** | "Hip Dominant Leg Press" (`sourceName`) | What the plan *says*. Titles, preview, sharing |
| **Movement** | `leg_press_wide` (library id) | Volume, muscle coverage, balance, substitutions. Unchanged |
| **Your station** | "Hammer Strength leg press · feet high" (custom exercise, `variantOf: leg_press_wide`, at gym G) | What you *log*. History, prefill, progression, records, units, setup |

The workout card reads:

```
Hip Dominant Leg Press                        ← the author's line, always
Hammer Strength leg press · feet high · seat 6  ← your station here (or "Pick your machine")
2 × 6-10 · last time 140 kg × 9
```

The author's name never disappears, so following the programme stays obvious. The second line is
what the numbers belong to.

### Where the memory lives: per gym, by line first, by movement second

Add a second map next to `machines`:

```js
gym.lines = {
  'an4|Hip Dominant Leg Press': { use: 'cu_hs_legpress', at: '2026-12-04' },
  'an4|Tricep Extension (Cable)': { use: 'cu_kneeling_rope_ext', at: '2026-12-04' },
  'an4|Romanian Deadlift (Barbell)': { asWritten: true, at: '2026-12-04' },   // answered: no special kit
}
```

- **Line key** = `(family || programmeKey) + '|' + sourceName`. Using the family means moving from
  Alberto's Arms version to his Chest version keeps every answer. A line with no `sourceName`
  (generated or our own plans) uses the movement id, so it falls back to today's behaviour.
- **Lookup order** (`Training.stationFor(line, block, gym, custom)`):
  1. `gym.lines[lineKey]`: this exact line at this gym.
  2. `gym.machines[exerciseId].use`: any plan's movement at this gym (today's mapping, kept).
  3. The movement as written.
- **Answering writes both** by default. The line gets the answer, and so does `machines[exerciseId]`
  *unless* this block has another line on the same movement (the triceps case). Then it is
  line-only, and the sheet says so. A new programme that asks for a wide leg press then inherits your
  Hammer Strength press without asking.
- `asWritten: true` is a real answer ("a barbell is a barbell"), so the line is never asked about
  again.
- **No gym yet?** The first answer creates one called "My gym", made current, and says so in the
  toast. One gym is the default case, so this costs nothing, and a second gym later gets its own
  answers.

### When to ask: at the first session, only for kit that varies

Kit questions in doc 39 belong *before* the block, because they change the plan. This one is the
opposite: **you can only answer it standing in the gym, looking at the machine.** So it's asked in
the session, inline, never as a modal wall:

- **Which lines ask.** Only lines whose movement is `machine`, `cable`, `smith` or plate-loaded, or a
  `sourceName` naming kit the library doesn't model. Dumbbells, barbells and bodyweight lines don't
  ask, because the implement is the same everywhere. For Alberto that is about 15 of 24 lines, and in
  any one session 3–6.
- **The prompt.** On the card, under the author's line: a dashed chip **"Which machine here?"**.
  Tapping it opens the station sheet. The card stays fully loggable without an answer.
- **No answer is an answer.** If you tick the first set without answering, the line is recorded
  `asWritten` for this session only. The chip shows again next time, and stops after two sessions
  with no answer (`skipped: 2`) so it never nags. The gym editor still lists it under "Not set yet".
- **The preview warns, it doesn't block.** `SessionPreview` and the week card show
  "3 machines to pick at the gym" once, so nobody is surprised.

### The station sheet: the fastest path to "exactly this machine"

Opened from the chip, from the movement menu ("Your machine for this"), or from the gym editor.
Top to bottom:

1. **Yours already.** Saved custom machines whose `variantOf` (or whose parent's) matches this
   movement, from the existing "Your machines for this" query, most recently used first. One tap.
2. **Suggested.** From `suggestGymMachines` (the swaps you keep making) and from other gyms' answers
   for this line, marked "at <other gym>".
3. **The written movement.** "Just the <library name>, no particular machine", which records
   `asWritten`.
4. **Add the machine in front of you.** The existing `CustomExercise` form, prefilled:
   `variantOf` = this movement, the name = the author's line, a **brand row** of chips (Hammer
   Strength, Life Fitness, Technogym, Cybex, Matrix, Prime, Panatta, Gym80, Hoist, Nautilus, Atlantis,
   Other), and two optional fields that matter for overload: **units** (kg / lb / pin / plates a side,
   the existing machine-units sheet) and **setup** ("seat 6, feet high", stored with `setupFor`).
   `findDuplicate` runs on save, so the three-incline-press problem from doc 38 can't come back.
5. **Scope line** under the button: "Used for Hip Dominant Leg Press at Bodybuilding gym. Other plans
   that ask for a wide-stance leg press here will use it too." This becomes "only this line" in the
   two-lines-one-movement case.

### What happens to the numbers

- History, prefill, records and progression run on **the station's id** (they already key on
  `exerciseId`, and `applyGym` already swaps it in before `prefillSets`). There is nothing new to
  build here.
- **The first session on a new station** borrows the parent movement's numbers through
  `lastReference`, marked "from Wide-stance leg press". This is the honest version of StrongLifts'
  estimate: shown as a reference, never typed in for you.
- **A different gym** gets a fresh station (a different machine), with its own history. The
  exercise page shows both stations under the movement, so the person can see their numbers at each
  gym.
- **Volume and balance** keep reading the movement (`variantOf` parent), so a station never changes
  the plan's maths.

### Every programme in the author's words

`namesAsWritten` is on for Alberto's four versions. Extend it, programme by programme, after checking
each one's `sourceName`s read well. Raptor and T-Rex (spreadsheet names) are fine. Brachio's
abbreviated names ("DB Seated Shoul…") need a tidy-up pass before they're shown. Once every shipped
programme is on, drop the flag and make it the default. Imported and community plans already carry
`sourceName` (`templateOf`, `blocksFromFile`), so they get it for free.

## Fidelity audit: Alberto's 31 names → our movements

`c29866e` shows his names everywhere. Underneath, a few lines are approximations, which matter for
the muscle maths and for what the picker suggests, not for what the person sees. Each one is fixed
for good by the person's own station answer:

| His line | Our movement | Note |
|---|---|---|
| Glute Bridge (Barbell) | `glute_bridge` (bodyweight) | No barbell floor bridge in the library. Add `bb_glute_bridge` (equipment barbell) so load logging is right |
| Seated Anterior Delt Press | `bb_ohp` | Seated, and his notes say a stretch hold. Muscles are right; add a seated barbell variant |
| Prone Rear Delt Row (Cable) | `cable_row_wide` | Prone on a bench, pulling cables. Muscles are right (upper back, rear delts) |
| Tricep Extension (Cable), on knees | `overhead_ext_cable` | Same movement id as his standing overhead line. This is exactly why station memory has to be keyed by line |
| Hip / Quad Dominant Leg Press | `leg_press_wide` / `leg_press_narrow` | Foot placement, as his notes describe |
| Straight Leg Calf Raise | `standing_calf` | Straight knee = standing calf |

## Build order (each a PR, tests in `tests/station.test.js`)

1. **Engine:** `lineKey`, `stationFor`, `gym.lines` (optional, defaults to `{}`, with a `store.test.js`
   case), and `applyGym` reading lines first. Tests: the lookup order, family-shared keys, the
   two-lines-one-movement case, and `asWritten`.
2. **The chip and the station sheet in the session.** Machine/cable/smith lines only, and the
   no-answer rules. Tests through `mount(TrainSession)`.
3. **"My gym" auto-create** on the first answer.
4. **Preview and week card:** "N machines to pick at the gym", and the station as the second line
   wherever a line is listed.
5. **Gym editor:** "Machines for your programmes", grouped by programme, with "Not set yet" and
   "Change" rows.
6. **Library additions** from the audit (`bb_glute_bridge`, a seated barbell press) and regenerating
   Alberto's templates (`tools/gen-alberto.mjs`).
7. **`namesAsWritten` for the other programmes**, after a name tidy-up pass.

## Built (all seven steps, one change on the branch)

D1 and D2 were confirmed as recommended, and the family is named "Alberto Nuñez Upper/Lower".

- Engine in `app/training.js`: `lineKey`, `stationFor`, `stationAsks`, `rememberStation`,
  `forgetStation`, `gymStations`, `stationQuestions` and `ensureGym`. `applyGym(rows, gym, custom, block)`
  looks up the line first, then the movement, then the plan.
- Session (`train-session.jsx`): a "Which machine here?" box on the card, the station sheet (yours,
  your other gyms, new machine with maker chips, a library version, search) and "At {gym} · {machine}"
  under the author's line. After two skips the line stops asking.
- Preview (`train-build.jsx`): the station shown as the subtitle, and "N machines to pick at the gym".
- Gym editor (`train.jsx`): "Machines for {programme}" rows, each offering "Machine units" and "Ask me again".
- Library: `bb_glute_bridge` was added, and Alberto's Seated Anterior Delt Press now maps to `seated_bb_ohp`.
  Both have cues, and the templates were regenerated.
- Step 7 went narrower than planned. `namesAsWritten` is on for Quinton Pulliam's `qp5` and `pplh5`.
  Our own programmes (mac4, mac5, mach5, bb5) keep library names, which already match almost word for
  word; bb5's shorthand ("French Press (OHTX)") would read worse. Stations work in every programme
  whatever this flag says, because the key is the line's author name.

## Decisions (confirmed)

- **D1 · Ask in the session, not before.** Recommended, because only the person in the gym can
  answer. The alternative, a "set up your machines" page before week 1, is a 15-question wall for
  Alberto's plan.
- **D2 · An answer covers other plans too, by default.** Recommended, because the leg press at your
  gym doesn't change when the programme does. Line-only when the plan uses one movement twice.
- **D3 · No answer never blocks logging.** Recommended. The cost is a session whose numbers sit on
  the generic movement, and the chip asks again next time.

Sources: [Boostcamp, swap exercises](https://www.boostcamp.app/features/swap-exercises) ·
[MacroFactor, gym profiles](https://help.macrofactorapp.com/en/articles/300-set-up-your-gym-profiles) ·
[MacroFactor, swap exercises](https://help.macrofactorapp.com/en/articles/332-swap-exercises) ·
[Alpha Progression, available weights](https://alphaprogression.com/en/glossary/available-weights) ·
[Hevy, custom exercises](https://www.hevyapp.com/features/custom-exercises/) ·
[StrongLifts, replacing exercises](https://support.stronglifts.com/article/130-how-to-replace-exercises-in-your-workout-android) ·
[Fitbod, gym profile](https://fitbod.me/blog/your-gym-profile/)
