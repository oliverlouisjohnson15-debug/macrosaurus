# Progress asks for the check-in once

Written against: b291983

## Evidence chain

- Surface: Progress tab (`Goals` in `app/src/app.jsx`), on check-in day.
- Problem: the check-in was asked twice on one screen. Chompers' box says "Your weekly check-in is
  due" with **Check in now**, and the "Weekly check-in · Due now" row below carried its own gold
  **Check in** button. That is two asks, and two gold buttons with the tab bar's + as the third.
- Design evidence: DESIGN.md Page rules 4 "Each idea said once"; Colour "Gold appears once per
  screen"; round 11 "Each piece gets one home"; Visa, Fluent 2 and Elastic EUI all limit a layout
  to one primary/filled button.
- Owner: `checkinRow` in `Goals`.
- Scope and affected surfaces: Progress only. The check-in flow itself is unchanged.
- Uncertainty: none.

## Design decision

The box is the ask. The row stays as the place that says *when* (it is still useful when the box is
showing something else), but on check-in day it is a plain row, "Weekly check-in · Due now · two
minutes", that opens the same check-in on tap. No button inside it.

## Reuse

- `Row` with `onClick` (gets its chevron), as every other row in the same card.
- Exemplar: the not-due row beside it ("Next check-in").

## Changes

1. `app/src/app.jsx` `Goals` `checkinRow`
   - Change: the due branch drops `trailing={<Btn kind="accent">Check in</Btn>}` and `chevron={false}`
     and takes `onClick={onCheckIn}`; its sub reads "Due now · two minutes".
   - Preserve: "Due now", the not-due wording and "Check in early".
   - Verify: one gold button or none on Progress; the row opens the check-in.

## Scope

- Inherit: Progress, mobile and desktop.
- Verify: the paused state still hides the row.
- Exclude: the box's own wording (round 11).

## Validation

- Product: on check-in day, tapping either the box's "Check in now" or the row starts the check-in.
- Interface: Progress at 390 px; the tab bar's + stays gold because nothing else on the page is.
- System: no new component.
- Repository: `npm test` → all pass, including "a due check-in is asked once" in
  `tests/checkin-scenarios.test.js`.

## Stop conditions

- Stop if the box is not shown on Progress on check-in day (then the row needs its button back).

## Design documentation

- Recorded in DESIGN.md Page rules: "One ask per thing".
