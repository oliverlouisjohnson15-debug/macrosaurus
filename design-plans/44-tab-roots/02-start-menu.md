# 02 · The start menu, built

The ask: "I don't really like the text based menu options … any better options … more fun and gba",
then option B ("simple and works"), then "go ahead and ensure any place these menus are similar are
updated to match".

## What changed

**One component.** `Section menu` makes each `Row` inside it a menu line. The window has a 2px
notched ring; each line shows the ▶ cursor, a pixel icon, a 16/600 title and an optional pixel figure
with a Plex unit. A `--sunk` description strip at the foot carries the highlighted line's detail.
The first line starts highlighted. A finger's first tap moves the cursor and a second tap opens the
line. A keyboard press (any click with `detail === 0`) opens at once, so keyboard and switch users
lose nothing. The strip is a polite live region, and unselected lines keep their detail as
screen-reader text. DESIGN.md Shape now describes the menu, and plain rows remain for lists
(diary entries, history).

**Where it is used.** These are every page group of choices:

- Today: Training, Recovery, Journey
- Progress: Your plan, Check-ins, More
- Train: More, Schedule, This programme, Start one, and the programme screen's More
- Cook: More
- Play: Talk, Trophies, Dress up, Streak
- You: every settings group and the account line

It is deliberately not used in sheets (meal options, day options). Those are action lists you open
to do one thing, and a second tap there is friction rather than play.

**Figures on lines.** Weigh-ins this week, check-ins so far, energy burned a day and the streak are
pixel figures on their lines, so the menu reads like an inventory.

## The page reworks from the canvas

| Page | Canvas | Built |
|---|---|---|
| Today | Tap a macro for its detail in place | Built. Each macro column is a button. The detail shows eaten of target, the food most of it came from today, and Log food. The calorie figure still opens the day sheet |
| Progress | Range buttons priced by the change; weekly columns with a week detail | Prices built: each range shows the trend's change over it. A range reaching past the first weigh-in is dimmed with one line saying why. The weekly column chart was **not** built, because the line chart also serves body fat and lean, and it already has tap-a-point |
| Food | Empty meal offers priced starting points; tap a food for an in-place stepper with Undo | Starting point built: "Same as yesterday / Tuesday", priced in kcal, one tap, with Undo. The in-place stepper was **not** built. A tap opens the edit sheet, which already edits the amount and deletes with Undo, and the row also carries press-and-hold drag, which an in-place stepper would have to share a gesture with |
| Train | The week as hero with a day editor | **Not** built. The week strip already opens a day on tap and moves it on hold within the week, and the next session stays the hero because it carries the screen's one gold action |

## Screens

`menu-today.png` (protein open), `menu-progress.png`, `menu-food.png`, `menu-train.png`,
`menu-play.png` and `menu-you.png` are the build after this round. `after-*.png` are the state
before it (round 1).

## Tests

- `tests/start-menu.test.js`: windows and line budget, the first line highlighted, a finger tap
  selecting and a second opening, a keyboard opening at once, screen-reader detail.
- `tests/page-rules-tabs.test.js`: the Today macro detail and the priced Progress ranges.
- `tests/food-empty-meal.test.js`: the priced starting point, the copy and its Undo, and the empty case.
