# Round 6: what only Macrosaurus does

Canvas page: "Round 6 · What only Macrosaurus does". Boards:
- `R6Ideas`: the six ideas.
- `R6Valley`: idea 1.
- `R6Plans`: idea 2.
- `R6Talk`: idea 3.
- `R6Postcard`: idea 5.

Every AI tracker now logs from a photo or a sentence, so that is not the differentiator. Macrosaurus
has three things the others don't:
- a world that remembers you,
- a coach that plans ahead as well as logging,
- an engine that keeps the week's total fixed (Weekly shape, design-plans/42).

These ideas use the box to reach all three.

## The ideas

1. **The valley grows.** Every logged day plants something, and a fully logged week grows a tree. A
   finished programme leaves a stone arch, and a personal best plants the one gold flag. Drag the
   valley to walk back through your weeks. A missed day leaves bare ground, and nothing wilts.
   *Built from:* day logs, sessions and bests. *New:* the art and the walk-back view.
2. **Tell it your plans.** For example "Big dinner Saturday", "Spain Thursday to Monday" or
   "Christmas week". Chompers reshapes the week and shows it before it counts. The day you set is
   solid, the flexing days are pale, and the week's total doesn't change. You choose which days pay:
   five days at −133, or two days at −332.
   *Built from:* Weekly shape's flex model (`flexWeek`, `adj`, `keep`) and diet breaks.
   *New:* a one-off dated day and the parse.
3. **Hold A to talk, from anywhere.** Press and hold the gold A on any tab, talk, and let go to send.
   Slide away to cancel. It knows which tab you're on, so "8 at 102.5" on Train logs a set. A tap
   still opens the camera.
   *Built from:* the box's parse. *New:* speech-to-text and the hold gesture.
4. **Chompers learns your words.** "The big bowl", "mum's lasagne", "my usual coffee". It asks once,
   then remembers. You can see and edit them under "Words I know" in the dino's profile.
   *Built from:* saved foods and recipes. *New:* an alias table.
5. **The Sunday postcard.** A pixel card of your valley and week: days logged, sessions and any best.
   Weight is off unless you add it. It's shareable, so it doubles as marketing for the App Store
   listing.
   *New:* image export and the share sheet.
6. **Later: dinos visit.** When you and a paired friend both log, their dino turns up in your
   valley. There's no scoreboard and no food is shown. This needs accounts and sync, so it waits
   for the native app.

## What we don't add

Leaderboards, a badge for everything, streak shame, or anything that rewards eating less.

## Recommendation

Launch with 1, 2 and 3. The store pitch is: "Tell Chompers what you ate, and what you're planning.
Watch your valley grow." Add 4 and 5 in the first update, and leave 6 for after the native app.

## Build order (updates 05's order)

1. Shared `ChompersBox` and `useDueQuestion`.
2. Home: the meal question, weigh-in and close the day.
3. Tell it your plans. This adds a one-off day to the flex engine, with tests in `app/engine.js`.
4. Hold A to talk.
5. The living valley (see 07-living-valley.md, which replaces the walk-back view).
6. The Progress check-in in the box.
7. Train's decision in the box.
8. Food's fix-by-voice.
