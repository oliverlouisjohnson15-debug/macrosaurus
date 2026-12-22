# The last sweep

Checked on the canvas: 30 scenarios, all passing, plus every board looked at in place.
Clean session, double tap, hop ahead and back, hop in a warm-up or a rest, swipe, undo after a hop, look back and
correct (reps and weight), one more set, one fewer, drop set, pairs, swap part-way, later, skip, add, find, leave
and carry on, finish early, close and reopen, other days, short on time, notes, flip back, every weight step.

## Found and fixed in the design

- The rep keys took a third of the thumb area and turned the logbook into a caption. Now the line is the input.
- Correcting a set could change its reps but not its weight. Now both.
- Nothing showed that the lift's name could be tapped. It has the dotted underline now.
- Pairing, set count, drop sets and machine choice had nowhere to live. "More for this lift".
- Closing the finish page threw today's page away. It now stays, and can be reopened and corrected.
- Sparkles covered the clock after a beat.

## Found in the live app, fixed in the build

- 1.25 kg steps are rounded and saved wrong (step 1).
- Sound off also turns off the rest notification (step 7).
- Warm-ups ignore the machine's own steps (step 1).

## Drawn but not working on the canvas

Programme, and Photograph the machine. Both exist in the app and are kept.
Weights, history and the dinosaur's colours on the canvas are samples.

## Decided

The dinosaur walks your rest. The line is the input.

## Built, and a full workout run through it

The app's real pages, walked start to finish in a browser at 390 light and dark and 320 by 560, on made-up
sessions and on a read-only copy of a real history (four sessions of a real week, 51 sets). Found and fixed:

- "How hard was it?" was asked again after leaving and coming back. Now once.
- A heavier set that fell short of the range was drawn as a beat. Now plain, and the next set comes down.
- A note such as "Seat 4" was only a note. It can now be saved as the set-up.
- **A session opened and left hid that day's real one**: last time's weights came back empty. This is in the
  live app too. `Training.workOn` reads the log with the work in it.
- Asked for 22 kg dumbbells in a gym that has 22.5. A weight used on that lift before now wins.
- The finish page hid that later sets were lighter. The weight is written again wherever it changes.
- The reps waiting on the line dropped one every set. They now follow how today compares with last time.
- The rest clock scrolled away on the smallest phones. It takes the title's place at the top.
- The Train page and the session could show different weights. They now ask the same function.

Tests: `tests/train-logbook.test.js`. Not checked: photographing a real machine.
