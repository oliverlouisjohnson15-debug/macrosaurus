# Round 7: the living valley

Canvas page: "Round 7 · The living valley". Boards:
- `R7Eco`: the rules, a 90-day time-lapse, a quiet week and night.
- `R7Home`: Home with the valley as the hero. Press Play, log lunch, and watch the stream come back.

This replaces idea 1 from round 6 ("The valley grows"). Round 6's valley collected things: a plant a
day, a tree a week, arches and flags. It got busy, the rules were arbitrary, and the art didn't
match the dinos. Here the valley is one small ecosystem. It starts dry: showing up brings water,
water brings green, and green brings life.

## The three layers

Each layer has one cause, so you can read the valley at a glance.

| Layer | Driven by | What you see |
|---|---|---|
| **Water** is this week | Days with anything logged in the last 7 | 0: a dry spring. 1: a trickle. 2–3: a pool. 4–5: a stream. 6–7: a river. Log today and it rises today. |
| **Green** is all time | Total days logged | 7 days: ferns at the water's edge. 30: cycads and horsetails along the stream. 90: a grove and a gingko under the volcano. Green never goes away. |
| **Life** follows | Milestones | Dragonflies come when the stream runs. Vita, a neighbour, moves in at 30 days. Pterosaurs fly over at 90. A friend's dino visiting fits in here later (round 6, idea 6). |

A quiet week lowers the water. The dry stream bed shows where it ran, and nothing green is lost. The
next logged day brings the water back. Fast feedback comes from the water, and never losing anything
comes from the green. That matches Lally et al. (2010): missing one day didn't set habits back.

## Rules that keep it honest

- **Only logging moves it.** It reads whether a day has anything logged, never what was eaten or how
  much. That keeps it neutral about food, as DESIGN.md requires.
- **Training grows Chompers, not the valley.** The two don't compete for the same reward.
- **Nothing to collect, buy or lose.** No counts, no shop, no wilting.
- **One line from Chompers when it changes.** For example: "Logged. That's four days this week, so
  the stream's running again." The line comes with Undo, as in round 4.

## Chompers lives here

- Morning: drinks at the spring.
- After you log: eats berries from the bush (the `eat` strip).
- Day closed ("Done for today", `dayClosed`): sleeps by the ferns at night, with fireflies over the
  water. Vita stays up and keeps watch.
- Otherwise: idles at the water's edge.

## Home

The valley is the hero, at 390×219, with kcal left as its HUD. Under it are the macro strip and
Chompers' box (round 5).

The **"Your valley · day 34"** row replaces the "Logging this week" strip. It has a seven-cell water
meter and a label such as "a pool · 3 of 7 days" or "stream running · 4 of 7". Tapping it opens the
full valley.

## One pixel grid

The scene is 160×90 px on the same grid as the 24 px dino sprites, and is drawn with crisp edges.
Every plant is from the dinosaurs' own time: ferns, horsetails, cycads and gingko. The palette is
DESIGN.md's warm paper and muted ink, with the water as the only saturated blue.

The canvas prototype draws everything as SVG rects from ASCII grids. For the app, either:
- export the same grids to PNG strips next to the sprites, or
- keep the SVG and render it in a `ValleyScene` component.

## Data

All of it is already stored:
- `daysLoggedLast7`: from day logs, using the same "anything logged" test as the week strip.
- `daysLoggedTotal`: the count of days with anything logged.
- `dayClosed(db, iso)`: for night.

Nothing new is saved, so there's no migration.

## Build order change

In 06's build order, step 5 ("The valley grows, with the walk-back view") becomes "The living
valley". Build `ValleyScene(stage, water, night)`, then the Home row, then the Chompers behaviours. The
walk-back view drops: the dry stream bed and the green already show the history.
