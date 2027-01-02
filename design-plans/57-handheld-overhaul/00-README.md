# 57 · Handheld overhaul

The ask (2027-01-02): reuse the handheld look of the darts app, keep Macrosaurus's identity, condense
the UI, and stay serious enough for a health app. Later rounds: improve the terrarium, rework Progress,
give Home more wow, and **tie the fixes into the overhaul** rather than shipping them on their own.

Mockup: the "Macrosaurus, handheld overhaul" design canvas. Nothing here is built yet.

## The model
1. Playful frame, serious numbers. Pixel type is for the page title, the big number and the main button.
2. One heavy frame a page, one gold button a page.
3. Every figure has one source, and every target opens its working.
4. Losing faster than planned is never praised. Over target is never a warning.
5. Only logging moves the valley. Green never goes away.
6. No top bar. Home and the valley wear their title on the sky; every other page has a plain title on
   the paper, with settings at the right and Back at the left.

## Three fixes, built in
| What's wrong today | Where | What the overhaul does | Lands in |
|---|---|---|---|
| "Ahead of plan" in green until you lose at twice the planned pace | `progressVerdict`, `app/src/app.jsx` | On a cut, anything past the 0.15 kg deadband reads "a bit faster than planned" in plain ink, and a clear caution past the 1% of bodyweight a week the Goal page quotes | Step 1, shown on Progress |
| The same figure differs by page (0.8 or 0.73 kg a week; burn 2,744 or 2,312 to 2,852) | Two rate functions: `trendRateKgPerWeek` in the app, `Game.trendRatePerWeek` in `app/game.js`. Burn is shown from more than one reading | One `figures(db)` for trend weight, rate, burn range and ETA. Every page and Chompers read it | Step 1, used by all pages |
| The goal forecast starts from the saved profile weight, so it says 12 weeks where the trend gives 10 | `projectGoal`, and the `Game.goalETA` call in the Goal page | Both start from the trend weight, and fall back to the profile weight only before the first weigh-in | Step 1, shown on Goal and Progress |

## Build order
0. **The setup safety fixes** in `02-first-run.md`. Small, and can ship on the current look.
1. **Figures first.** `figures(db)`, the verdict wording and the forecast, each pinned by tests. No new
   look yet, so a wrong number can't hide behind a new page.
2. **Tokens and parts.** Page titles, frames, buttons, meters, both themes. Update `DESIGN.md`.
3. **First run and Home, together.** See `02-first-run.md`. Brought forward for January: they share the
   scene, the readout and the first log. Home: the valley opens the page, Chompers stands on the readout, one suggestion to log.
4. **Progress.** Trends and Plan, in question order.
5. **The valley page.** New art, seven arrivals, look ahead.
6. **Food, Train, Cook, Check-in, You.** Then the awkward days: first day, over, back after a gap, large text.

## Home
- The scene follows the clock (day, sunset, night) and the real valley state.
- Logging is the moment: Chompers eats, the number counts down, the bars fill, one line from him. Undo
  runs it back. It is the same whatever was eaten.
- Reduced motion gets the end state at once. The number is real text throughout.
- "Dinner next" stays above the fold on a 390 × 844 phone.

Previews: `first-run.png`, `home.png`, `progress.png`, `valley.png`.
