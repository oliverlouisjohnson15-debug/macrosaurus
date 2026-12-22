# 50 · Train, rebuilt around the set

Asked for: "something much cleaner and more efficient but also modern cutting edge and different to
usual workout apps", tuned for the programmes we ship. Then: one name per machine (from a photo), one
name per lift, and a short-on-time button.

`before.png` and `after.png` are the demo account: the Train page, then a session just opened.

## The idea

Every workout app draws a session as a table. Here **the set is the unit and it is drawn once**: a
session is a stack of blocks, one column a lift, one block a set. The same picture is the hero, the
header of a live session, a day on the block map and a week in the gallery.

## The model

1. **One lift at a time, one thumb.** Nothing to scroll in a session. Lifts are changed by tapping the picture.
2. **Tapping the reps you got logs the set.** The weight is already there. Gold is what you did last time.
   With no weight known, the pad waits: "Set the weight first" or "No weight used".
3. **One strip, one message**, most urgent first: rest, a question about today, which lift, which
   machine, what to know before set one, what you are up against.
4. **Reps left is asked in the rest**, and only where the plan leaves some. Never filled in for you.
5. **Blue is done, green is better than last time.** Never red.
6. **The block is a map**: a row a week, a cell a day, each cell its session. Tap to open, hold to move.
7. **Undo, not confirm.** Finish, skip, cut and move all happen on the tap.

## Short on time (`Training.fitSession`)

Says how long you have, lists what changes, then does it, for today only. In this order: pair small lifts
that share no muscle; take small lifts to 2 sets; drop small lifts whose muscle something else trains;
take big lifts to 2; drop other small lifts. A big lift is never dropped. If it cannot fit, it says so.

## One name per lift

- The library had 16 lifts in it twice. `Training.SAME_LIFT` keeps one of each, and `Training.oneName`
  moves saved history onto it as the account loads. No set is lost.
- `Training.styleName`: maker, then the lift ("Hammer Strength incline press"). New machines are saved so.
- `Training.nameTidy` + the Tidy names sheet (Lifts page): machines saved more than once, each a
  choice, and the rest renamed together. Undo puts the whole record back.

## A photo of the machine (`app/src/train-names.jsx`)

The model may only answer with ids from our own library plus a maker it can read, so the same machine
always gets the same name. The fast model reads it; the stronger one only when that is unsure. Unsure
means asking, never picking. A machine already saved is offered as itself. Premium, with one free go;
the gate is in `supabase/functions/ai-proxy` and **has to be deployed** before the first real scan.
Reading accuracy on real gym photos has not been measured.

## Also fixed

- With no sleep or HRV synced, a session opened on "Readiness 0. Rough night". No data is now no message.
- Merging two saved machines now also moves the gym's per-line answer, setup note and kit choice.

## Changed on purpose

- The set table, steppers on each row, RIR column, drag grips and finish dialog are gone from a session.
  Reorder is Options, More for this lift, Move earlier or later.
- An either/or line is asked before the first set and gone after it, rather than drawn locked.
- Author programmes: no line, set, rep, rest or note moved. Their hashes in `programme-balance.test.js`
  changed only because duplicate ids now point at the lift kept.
