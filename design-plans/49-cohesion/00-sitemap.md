# 49 · Cohesion: sitemap and audit

The ask: "I still have a lot of pages I'd like to update and make more cohesive. Can you do a sitemap
and find more areas for improvement?"

Audited at commit `5e8e89a` (round 11 live), on the demo account at 390 px in the light theme.
Screens come from `node tools/shot.cjs`.

The full-page shots in `subs-*.png` hide fixed layers. In those shots each sub-screen shows the tab
bar's name ("You", "Food") instead of its own back bar. On a phone the back bar is there ("← Goal",
"← Shopping list"), which was checked with `sheet` viewport shots.

## Sitemap

```
App bar: egg · context (date / block name / Food / Progress / You) · Chompers' lane · cog (You)
Tab bar: Today · Food · [gold A: tap snap, hold talk] · Train · Progress

Today (Home)
├── Valley hero: kcal left, eaten of target, quiet line (adjustment / Day closed · Reopen)
│   └── tap the number → Today's detail sheet (macros, "Balance carbs & fat")
│       └── the adjustment line → Today's target sheet
├── Macro strip (Protein · Carbs · Fat · Fibre, each opens in place)
├── Chompers' box: one question (weigh-in › check-in › meal due › Done for today? › coach line)
│   └── talk in the box: Read › Check › Add, "Change amounts or foods" sheet
├── One prompt row (a plan banner, diet break, phase review or Premium nudge)
└── Rows: Your valley (→ Chompers' profile: growth, field notes, Outfits, Words I know)
          · Next session (→ Train) · Recovery (Peek, sheet)

Food
├── Diary (Seg Diary | Cook)
│   ├── Day stepper and "···" menu
│   ├── kcal left meter and macro bars
│   ├── Chompers' box ("What did you eat?")
│   └── Meals: Breakfast · Lunch · Dinner · Snacks, each with ··· and + (→ Log sheet:
│       search, Quick add, Estimate, Drink, "Usual for breakfast")
└── Cook
    ├── Search and filters, "Fits what's left" hero (Log a serving)
    ├── Your recipes → Recipe (Per serving, Re-work the macros, Start cooking, Ingredients)
    │   └── Build a recipe · Import a recipe · Update with a photo
    └── More: Meal plan · Shopping list · Discover (Premium) · What can I make? (fridge)

Train
├── Session card: Next · day · Start (gold), Chompers' note inside when there is one
├── Week n of N meter · This week (day grid, Change days)
├── More: History (Sessions | Lifts) · Programmes (Macrosaurus picks, Community)
│         · My programme (Schedule, Muscle coverage, Review, Start one) · Empty session
│         · Ask Chompers (sheet)
└── Session player (sets, rest timer, How it went) · Builder (Sets and reps, Which machine?,
    Machine setup, Your kit, Merge days)

Progress
├── Weight hero: rate, trend, To your goal, 1W–All Seg, chart, ChartStrip, four stat tiles
├── Chompers' box (the check-in, "Ask how it's going")
├── Am I eating to plan? (chart card)
├── Your plan: Goal · Calories & macros · Weekly shape · What's coming up
├── Check-ins: Weekly check-in (Check in) · Weigh-ins
├── More: Energy · Coaching · Fresh start
└── Weekly check-in sheet (6 steps) · Weigh-ins · Your plan over time

You (cog)
├── Macrosaurus Premium card (Try 7 days free)
├── Account → Account (Free plan, AI logs, Invite friends, Change password, Replay the tour,
│             Export, Sign out, Help & legal, Danger zone: Reset data, Delete account)
├── Body: Body details
├── Food: Default meals · Share my recipes
├── Reminders & apps: Reminders · More integrations
└── Appearance: Theme · Units · Arrange Today
```

Contact sheets: `tab-roots.png` (the five roots), `subs-*.png` (sub-screens, four to a sheet).

## Design language

- **Audited surface:** the five tab roots of the PWA and the sub-screens and sheets one tap from
  them, as listed in the sitemap.
- **Design sources:** `DESIGN.md` (Colour, Components, Content budget, Page rules, Chompers' box and
  the valley), which `CLAUDE.md` names as the system.
- **Documented decisions:**
  - Gold appears once per screen: the primary action, or the + in the tab bar (Colour; `Btn` A).
  - "An exact number in fixed steps: Stepper (− value +). Never a slider" (Page rules 2).
  - "Each idea said once" (Page rules 4).
  - Anything that asks you something is Chompers' question in the box, one at a time (round 11).
- **Governing owners and consumers:**
  - `TabBar` in `app/src/app.jsx` draws the gold A button on every tab.
  - `Btn kind="accent"` makes the gold primaries.
  - `ShapeStepper` (`app/src/app.jsx`) is the stepper.
  - `Goals` owns Progress's Check-ins rows, and `GoalEditor` owns the Goal screen.
- **Explicit exceptions:** None documented.

## Findings

| # | Problem | Evidence | Proposed change | Scope | Confidence |
| --- | --- | --- | --- | --- | --- |
| 1 | Progress asks for the check-in twice. Chompers' box says "Check in now", and two sections down the Weekly check-in row has a gold "Check in" button. | **Contract:** Page rules 4, "Each idea said once"; round 11, "anything that asks you something is Chompers' question in the box"; Content budget, "at most one buddy prompt". **Runtime:** `Goals` builds `checkinRow` with `trailing={<Btn kind="accent">Check in</Btn>}` when `st.due` (app.jsx ≈18702). The box on the same screen asks the same question (`progress.png`). | While the check-in is due, the Weekly check-in row keeps its "Due now" line, and the button is removed. The row still opens the check-in when tapped. | Progress root | High |
| 2 | Two gold actions on one screen: the tab bar's gold A button plus the page's own gold primary. Train has "Start Lower B", Progress "Check in", You "Try 7 days free", Cook "Log a serving", Shopping list "Add", and What's coming up "Tell me what's coming up". | **Contract:** DESIGN.md Colour, "Gold appears once per screen: the primary action (or the + in the tab bar)"; `Btn` A is "once per screen". **Runtime:** `TabBar` always fills the A button with `--gold`, and each listed screen renders `Btn kind="accent"` or a gold `pixel-btn` (`train.png`, `progress.png`, `you.png`, `cook.png`, `subs-f-mealplan.png`). The R9Train board approved in round 11 already draws Train's A button cream next to a gold Start. | On a screen that has its own gold primary action, draw the tab bar's A button as `Btn` B (cream with the ink ring), as on the R9Train board. It stays gold everywhere else. | Tab bar on Train, Progress, You, Cook, Shopping list, What's coming up and any other screen with a gold primary | High |
| 3 | Exact numbers in fixed steps are set with sliders. | **Contract:** Page rules 2, "An exact number in fixed steps: Stepper (− value +). Never a slider". **Runtime:** `GoalEditor` pace is `<input type="range" step="0.05">` (app.jsx ≈19009, on Goal, `subs-p-goal.png`). Protein g/kg has `step="0.1"` (≈19083), the carbs/fat split `step="10"` (≈16400, ≈18662), today's carbs/fat shift `step="10"` (≈14314, Today's detail sheet), and cycle length `step="1"` (≈20582). | Replace each range input with `ShapeStepper`, showing the value in its own unit and keeping its current min, max and step. | Goal, Calories & macros, Today's detail sheet, Cycle tracking, and the onboarding pace (≈6497) | High |

## Improve first

**Finding 2, the second gold button.** It is the only finding that shows on every main tab, so it
does the most for "cohesive" in one change. It follows a rule already in DESIGN.md and a board you
approved, and the fix lives in one component, the tab bar.

## Areas that need your call (not proven defects)

These came out of the walk-through. Each has more than one right answer, so they are design
decisions for you, not bugs. They are listed roughly by how much they would make the app feel like
one product.

1. **Progress is about three phone screens long.** Content budget allows at most 3 secondary
   sections, and Page rules 5 asks for about two screens. Below the weight hero, Progress has the
   box, "Am I eating to plan?", Your plan, Check-ins and More: four sections and a box. Options: fold
   "Am I eating to plan?" into a row that opens its chart, or merge Check-ins into Your plan.
2. **Which window style is the house style?** After round 11, Home's rows sit in a hairline card,
   while Train's More, Progress, Cook, You and My programme still use the 2 px start-menu window
   (`Section menu`). Either every list goes hairline (only Chompers' box and heroes get the window),
   or Home goes back to the window.
3. **You leads with a sales card.** You's hero is "Macrosaurus Premium · Try 7 days free", and the
   Account screen repeats it as a second gold "Try Premium free for 7 days". Page rules 1 says the
   hero is the page's subject drawn as itself. Options: Chompers and your account as the hero, with
   Premium as one row.
4. **Food has three ways to add on one screen:** Chompers' box, a boxed + on each meal, and the gold
   A button. Food also draws its own macro bars, which look nothing like Home's strip. Options: drop
   the per-meal + in favour of tapping the meal name, and reuse Home's macro strip.
5. **The older sub-screens haven't had the design 48 pass.** Meal plan, Shopping list, Discover, What
   can I make?, More integrations, What's coming up and Reminders still use 12 px help text, bare
   "+ Add a recipe" links and full-width cream buttons. Each is a small `build-page` job, best done as
   one round.
6. **Sub-screens opened from Progress highlight no tab.** Goal, Calories & macros, Weekly shape and
   Coaching open from Progress but live under You, so the tab bar shows nothing active and Back goes
   to Progress.
