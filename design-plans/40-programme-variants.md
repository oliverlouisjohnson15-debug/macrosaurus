# 40 · Programme variants: one card, one question, the right block

Written against: `5fdeb86` (branch `claude/tender-dirac-hy47zt`).

## Where this started

The ask was to add Alberto Nuñez's Upper/Lower programme (Boostcamp, free, 18.5k people have run it)
as a 4-week Macrosaurus block, "picking the 4 most intense blocks". Reading the programme's own data
changed that ask:

- **The intensity never changes.** Each variation is 15 weeks long, and weeks 1-14 are identical:
  same movements, sets, reps and RPE. Even "Week 8 - Deload 1" is the same week. Only week 15 is a
  real deload, with one set on each of four lines. So there is no "hardest four weeks" to pick. Any
  four weeks are the same week four times, which is already exactly how a Macrosaurus block works
  (`programmeBlock`, `weeks: 4`, `shape: 'as-written'`).
- **What does change is the variation.** There are four: *Arms & Delts*, *Chest & Back*, *Quad*,
  *Glute-Ham*. The person picks one, and that pick is the whole decision.

So the real question is the one you asked next: **how does someone pick one of the four and get the
right block, and can the same answer tidy up the other programmes too?**

## What the four variations actually are

They are not four programmes. They are **one programme with four emphases**. All four use the same
four sessions:

| Session | Contents (abridged) |
|---|---|
| Delts & arms upper | front raise, anterior-delt press, cable lateral, overhead ext, rear-delt fly, rear-delt row, cable curl |
| Chest & back upper | DB bench, lat-row, DB incline, neutral pulldown, kneeling ext, hammer curl |
| Hip lower | glute bridge, RDL, hip-dominant leg press, seated leg curl, seated calf |
| Quad lower | quad-dominant leg press, leg extension, sissy squat, straight-leg calf, cable crunch |

A variation changes three things and nothing else:

1. **Which day opens the week.** Arms & Delts and Chest & Back run Upper, Lower, Upper, Lower. Quad
   and Glute-Ham run Lower, Upper, Lower, Upper. The emphasised session comes first.
2. **A set more on the emphasised lines** (2 sets becomes 3).
3. **One or two extra lines.** Chest & Back adds a cable fly. Quad adds a split squat. Glute-Ham adds
   a cable kickback. Arms & Delts adds a third set of DB laterals.

Weekly sets: Arms & Delts 51, Chest & Back 53, Quad 48, Glute-Ham 50.

The app already has this shape twice without naming it:

- **Express Four / Foundation Five** (`mac4`, `mac5`) are one programme at four days and at five.
- **PPL Plus / PPL Hybrid** (`qp5`, `pplh5`) are Quinton's plan, then Quinton's plan with Olly's leg
  days.

Today the gallery shows all of these as separate, unrelated tiles (`ProgrammeGallery`,
`train-tab.jsx:466`). Add Alberto's four and the grid goes from 6 tiles to 10, and four of them share
a name, an author and a split. A person has to open each one to find out what is different about it.

## Options considered

**A. Four separate tiles.** No new code, but it is the problem described above, made worse. The
difference between the four is one word, and it sits on a card that looks exactly like its three
neighbours. Rejected.

**B. One programme, with the variation as an "additions"-style ops layer.** Store the base once and
the variation as `PROGRAMME_ADDITIONS`-style ops (`training.js:5725`, `applyAdditions`). This saves
data, but it is the wrong tool. Additions are *our* edits on top of somebody's plan, with an on/off
switch and the "exactly as it was written" promise. A variation is *the author's own* plan. It also
reorders days, which `applyAdditions` cannot do. And every reader that does `programmeOf(key)`
(`lineSlot`, carry-forward at `train-build.jsx:258`) would need to know about the layer. Rejected.

**C. Turn variants into the priority muscle.** The builder already has a "Priority muscle" row
(`applyPriority`, `training.js:5962`): one set more on a muscle's lines, moved earlier. On the surface
that matches. But it is our heuristic, it works on one muscle rather than a body region, and it does
not add the author's extra lines. Shipping Alberto's emphases through it would mean the plan is no
longer his. Rejected as the mechanism. It is still worth reusing as a *default* (see "Smart default").

**D. A programme family: each variation stays a full programme, grouped under one card.**
Recommended. Details below.

## Recommendation: programme families

### Data: one new field, nothing renamed

Each variation stays a full entry in `PROGRAMMES`, with its own `key` and its own template,
transcribed as written. Two optional fields are added:

```js
{ key: "an4_arms", family: "an4", variant: { label: "Arms & delts", short: "Arms", order: 0,
    pitch: "Delts and arms first, three sets on the lines that build them." }, ... }
{ key: "an4_chest", family: "an4", variant: { label: "Chest & back", short: "Chest", order: 1, ... } }
{ key: "an4_quad",  family: "an4", variant: { label: "Quads", short: "Quads", order: 2, ... } }
{ key: "an4_glute", family: "an4", variant: { label: "Glutes & hams", short: "Glutes", order: 3, ... } }
```

Why this way: a block's `sourceRef.name` is still a single programme key. So `programmeOf`,
`programmeBlock`, `lineSlot`, `blockSlots`, carry-forward ("Start again from X as written") and
sharing all keep working with **no changes and no migration**. A family is purely a way of
*displaying and choosing*. The same field can be added later to `mac4`/`mac5` (`variant.label`
"4 days" / "5 days") and `qp5`/`pplh5` ("As written" / "Olly's leg days") as a separate, opt-in
change.

New helpers in `training.js`, all pure and testable:

- `programmeFamilies()`: groups `PROGRAMMES` by `family`. A programme without `family` is a family of
  one, so every existing caller keeps its current behaviour.
- `familyOf(key)`: the family and its sorted variants.
- `variantDiff(keyA, keyB)`: what changes between two variants, read off the templates (sets per
  muscle, lines added or removed, day order). The picker shows this, so no hand-written copy can drift
  from the data, the same principle `programmeSummary` already follows.

### Gallery: one tile per family

`programmeCards` builds one card per family, not one per programme. The tile is the same
`ProgrammeTile`, plus one line under the meta row:

```
┌──────────────────────────┐
│ ▣▣·▣▣··  (week strip)    │
│ Upper / Lower            │
│ 4-day upper lower split  │
│ by Alberto Nuñez         │
│ 4 days · 48-53 sets/wk   │
│ ◆ 4 versions: arms, chest, quads, glutes │
└──────────────────────────┘
```

Search and filter pills match against every variant's label too, so typing "glutes" or "arms" finds
the family. The pill for days filters correctly because every variant has the same `daysPerWeek`.
When `mac4`/`mac5` join a family later, the days pill should match if *any* variant fits.

### Preview: the variant is a picker at the top, and it swaps the whole sheet

`ProgrammePreview` gets a segmented row directly under the title, before anything else:

```
 Alberto Nuñez Upper/Lower
 What do you want to bring up?
 [ Arms & delts ][ Chest & back ][ Quads ][ Glutes & hams ]
 Quads first: three sets on the leg press, extensions and sissy squats,
 plus a split squat. 48 sets a week.
```

- Tapping a segment swaps the **entire** preview to that variant: the week strip, the day order, the
  "The week" list, sets/wk, and minutes per day. This is cheap because each variant is already a full
  card from `programmeCards`.
- Lines that differ from the family's baseline get a small marker ("+1 set", "added"), from
  `variantDiff`. That is how someone sees in two seconds what the choice actually does.
- **Start this programme** starts the selected key. `StartProgrammeSheet` shows
  "Alberto Nuñez Upper/Lower · Quads" so the choice is confirmed in the next step.
- The question is phrased as a goal ("What do you want to bring up?"), not as the author's internal
  labels ("Quad Dominant"). People know what they want to grow. They don't know what "dominant" means
  in a programme.

Use the existing `Seg` component on wide screens. Four labels don't fit on a 360px phone, so fall back
to a 2×2 chip grid using the same `ms-chip` style as the filter pills.

### Smart default: preselect the variation that fits

Opening the preview preselects a variant rather than making the person pick blind. In order:

1. **Their stated priority.** If the last block had `block.priority` (the builder's priority muscle),
   map it to a variant: delts/biceps/triceps go to arms, chest/lats/upper back go to chest & back,
   quads go to quads, glutes/hamstrings go to glutes & hams.
2. **Their history.** Otherwise use the muscle group that was furthest below its landmark over the
   last block (the volume landmarks the app already computes).
3. **Otherwise the first variant**, by `variant.order`.

When a default came from 1 or 2, one muted line under the picker says why: "Picked because chest was
your priority last block." The pick is always visible and one tap to change. It works the same way
the kit step pre-fills from `prefs.kit` and says so (doc 39).

### The next block: offer the next emphasis

This puts your original idea, running the four in a row, into the app as a suggestion rather than
something hard-coded.

When a block from a family finishes, the "Programme finished" card (`train-tab.jsx:1106`) gets a
second action under "See how it went":

> **Next: Chest & back emphasis** — same programme, the next version along. Your weights carry over.

Four variations × 4 weeks = 16 weeks, almost exactly the author's 15-week plan, with the emphasis
rotating instead of fixed. Weights carry over for free because the movements are the same across
variants, and the workout already shows last time's numbers per exercise, whichever block they were
logged in (`prefillSets` / `exerciseHistory`, `training.js:8118`). This reuses the existing
start flow (`startProgramme(key, iso)`) with the next key in `variant.order`.

## How this helps the other blocks

- **Express Four / Foundation Five** become one "Express / Foundation" family with the picker
  "How many days can you train?" [4] [5]. The gallery loses a near-duplicate tile, and the choice is
  framed as the real question people are answering.
- **PPL Plus / PPL Hybrid** become one family: [As written] [Olly's leg days].
- **Community programmes** (`browsePublicBlocks`) could later carry a `family` id when someone
  publishes a re-run with a tweak. That is out of scope here, but nothing in this design blocks it.

Each of these is a one-line data change once the family UI exists. Ship Alberto's four first, and
move the existing pairs in a follow-up so the change to existing programmes can be reviewed on its own.

## Transcription notes for Alberto's programme (for whoever builds it)

House rules (see the comment above `bb5`, `training.js:~5610`) apply: theirs is every movement, its order,
the sets, the rep ranges and the notes. Ours is rest, weekdays, substitutions and warm-ups.

- **Effort.** Boostcamp gives RPE ranges ("7-10", "8-10") or a flat 10. Map RPE 10 to `rir: 0`.
  Map a range to the first set at the low end and the last set at the top (for example, 7-10 becomes
  `rir: 3, rirLast: 0`). This matches the author's own guide: "RPE 7 means 3 reps shy".
- **Progression.** The author's rule is "hit the top of the range twice, not necessarily in a row, then
  add the smallest increment". That is double progression, which the app already does. Put it in
  `about` as written.
- **`reps_max` sissy squat** has no rep range. Write it as AMRAP if the target model supports it.
  Otherwise use 8-15 and put "to failure" in the planNote, clearly marked as ours.
- **Days.** Boostcamp says Mon, Tue, Thu, Fri/Sat (`weekdays: [1,2,4,5]`), so use
  `dayOfWeek` 0, 1, 3, 4.
- **Library matches.** 31 distinct movement names were checked against `Training.resolveDetail`.
  About 20 resolve cleanly. These need a hand decision or a new library entry, with `sourceName` kept:
  - "Seated Anterior Delt Press": no match.
  - "Lat Dominant Row (Cable)": no match.
  - "Standing Bicep Curl (Cable)": no match.
  - "Quad Dominant Leg Press": no match.
  - "Hip Dominant Leg Press": resolves to plain `leg_press`. Same machine, different foot placement,
    so put the placement in the note.
  - "Incline Bench Press (Dumbbell)": `resolveDetail` gives `db_bench`, which is wrong. Use
    `db_incline`. `resolveImportName` already handles this.
  - "Straight Leg Calf Raise": resolves to `single_leg_calf`, which is wrong. It means a standing calf
    raise.
  - "Tricep Extension (Cable), on knees": resolves to overhead. Check against the video.
  - "Prone Rear Delt Row (Cable/Dumbbell)": resolves to `machine_rear_delt_row`. It should be a cable
    row, with the DB version as an alternative.
- **Credit.** `author: "Alberto Nuñez"`, with the Boostcamp page as the source in the code comment,
  the same way Quinton's plans are credited. The deloads are deliberately left out (see top).

## Build order

1. `training.js`: `family`/`variant` fields, `programmeFamilies`, `familyOf`, `variantDiff`, and
   tests next to `tests/programme-gallery.test.js`.
2. Transcribe the four Alberto variants (`an4_arms`, `an4_chest`, `an4_quad`, `an4_glute`) and add
   the library entries listed above. `tools/verify-programmes.mjs` should pass.
3. Gallery: one tile per family, with search and pills matching variant labels.
4. Preview: variant picker, whole-sheet swap, diff markers, and the confirmation in
   `StartProgrammeSheet`.
5. Smart default (priority, then history, then first).
6. "Next emphasis" on the finished-block card.
7. Follow-up PR: fold `mac4`/`mac5` and `qp5`/`pplh5` into families.

Steps 1-4 are the feature. Steps 5-6 make it feel smart. Step 7 is the clean-up for the other blocks.
