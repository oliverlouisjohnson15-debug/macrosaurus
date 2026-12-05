# 44 · The tab roots against the Page rules

Written against `af7feb9`. Screens: `before-*.png` / `after-*.png` (390 px, `?demo`, paper theme).

## The ask

> We built new rules on how to make the UI and a lot of the pages, including the homepage, could
> do with a UI revamp.

The rules are `DESIGN.md` **Page rules** (from design-plans/42) and the **Content budget**. This pass
audits the four tab roots (Today, Food, Train, Progress) against them. It fixes what breaks a rule
and leaves what already meets it. No new tokens or components.

## Audit

| Page | Rule | Before | After |
|---|---|---|---|
| Progress | Budget: ≤ 3 sections of ≤ 4 rows | "More" held 6–7 rows, and three of them were about check-ins and weigh-ins | **Your plan** (goal, calories, weekly shape, coming up) · **Check-ins** (next check-in, weigh-ins, your plan over time; the schedule is the section's one link, "Schedule") · **More** (energy, coaching, fresh start) |
| Progress | 4. Each idea once | Fresh start's line ran to two clauses and truncated | One clause: "Nothing is deleted", or the date of the line drawn |
| Progress | Numbers read the same everywhere | "2236 kcal · set by…" | "2,236 kcal" (this also fixes the Settings row, which shares `planRows`) |
| Train | 1. Anatomy: the hero comes first | The block meter (Week 2 of 4) sat above the hero | The hero leads. The meter follows it as detail |
| Train | 4. One sentence of help per block | A drag hint and a count footer: two lines for one strip | One footer: "1 session left this week. Hold one to move it." The standalone hint stays only when you read a week ahead (no footer there) |
| Food | Words: say what people see | Macro rows labelled P / C / F / Fi | Protein / Carbs / Fat / Fibre, as on Today's hero |
| Food | 4. Each idea once | An empty meal showed "–" in its heading *and* "Nothing yet" under it | Only "Nothing yet" |
| Food | 7. Spoken names | Every meal's ⋯ was "Meal options" | "Breakfast options", "Lunch options", … |
| Today | 7. Every control has a spoken name with its value | Hero button: "Open today in detail" | "1,101 kcal left. Open today in detail" |
| Today | Type: Silkscreen only for tracked numbers | Fibre's "hit" was set in Silkscreen | Plex 15/700 |
| Today/Food | Same idea, same word | Fibre said "g left" on Today and "g to go" on Food | "to go" on both (fibre is a floor to reach, not a budget) |
| Food | Silkscreen figures | "1,101" in Silkscreen reads as "1.101": its comma looks like a decimal point | Pixel figures go ungrouped (the hero already was). Plex figures keep the comma |

## Left alone, on purpose

- **The Premium chip in the bar.** The AppBar spec allows only one action, and the chip is gold
  next to Train's gold Start button. It is a growth decision with its own history (`BarPremium`), so
  it is flagged here, not changed.
- **Progress hero** (range Seg plus chart inside the hero window). It counts as art plus its own
  control, not a card in a card. Its "78.0 kg" also shows on the Goal row, which is that row's state.
- **The Today buddy box and rows.** Already in rule order: hero, one buddy box, ≤ 4 rows.

## Not done

- No canvas round (build-page §2). These are rule fixes inside existing layouts, not new designs. A
  real redesign of any one page should start on the canvas.
- Dark theme not shot: `tools/shot.cjs dark` sets the browser scheme, but the app keeps its own
  theme setting.

## Verification

`npm test`: all pass. New: `tests/page-rules-tabs.test.js` pins the Progress budget, the Schedule
link, the grouped kcal, and Today's hero aria and fibre wording. Changed on purpose:
`tests/meal-header-macros.test.js` (an empty meal no longer shows a dash) and
`tests/food-log-menus.test.js` (finds the ⋯ by its new per-meal name).
