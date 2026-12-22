# Gold once per screen, including the tab bar

Written against: b291983

## Evidence chain

- Surface: every tab, with the raised tab-bar button (`SnapTalkButton`, `.ms-fab`).
- Problem: the tab bar's raised button is always gold, so any screen with its own gold primary
  (Train's Start, You's Try 7 days free, Body details' Save, Cook's Log a serving) shows two gold
  buttons and two competing "do this" signals.
- Design evidence: DESIGN.md Colour "Gold appears once per screen: the primary action (or the + in
  the tab bar)"; Btn "A: gold fill … once per screen. B: cream with an ink ring". Round 9's Train
  board already drew the tab button cream under a gold Start. Material allows one FAB per screen for
  the most common action; Firefox's Acorn system says a FAB is not for the screen's primary action
  when something else holds it; Fluent 2 and Visa allow one primary per layout.
- Owner: `.ms-fab` in `app/src/styles.css`; `Btn` in `app/src/app.jsx`.
- Scope and affected surfaces: the tab bar on phones. The desktop sidebar has no raised button.
- Uncertainty: about 20 older gold buttons are built by hand rather than through `Btn`.

## Design decision

The page decides. If the screen has a gold A button, the tab bar's button draws as B (cream,
ink ring, ink icon); otherwise it stays gold. It keeps its place, size and behaviour, so it is
always findable; only its rank changes. Done in CSS with `:has()`, so no screen has to remember.

## Reuse

- `Btn` tiers as they are; `var(--card)` / `var(--text)` for B.
- Exemplar: R9Train board (design canvas, round 9).

## Changes

1. `app/src/app.jsx` `Btn`
   - Change: the gold tier adds class `ms-a`.
   - Preserve: look and props.
2. `app/src/styles.css`
   - Change: `body:has(.ms-a, button[style*="background: var(--accent)"]:not(:disabled)) .ms-fab`
     → cream. The second selector catches the hand-built gold buttons. Both ignore `.ms-side`, the
     desktop sidebar, whose gold Premium door is hidden on phones.
   - Verify: Home, Progress and Food keep a gold button; Train and You draw it cream.
3. `app/src/app.jsx` desktop sidebar: class `ms-side`.

## Scope

- Inherit: every tab and sub-screen with the tab bar.
- Verify: sheets with a gold button turn the button behind them cream, which is harmless, since
  the sheet covers it.
- Exclude: converting the hand-built gold buttons to `Btn` (no visible change; separate cleanup).

## Validation

- Product: on any screen, one gold thing to press.
- Interface: the five tabs at 390 px, light and dark.
- System: one rule, no per-screen flags.
- Repository: `npm test` → all pass, including `tests/cohesion.test.js` (`Btn` marks gold only).

## Stop conditions

- Stop if `:has()` support is needed below iOS 15.4 (the button would just stay gold, as before).

## Design documentation

- Recorded in DESIGN.md Colour.
