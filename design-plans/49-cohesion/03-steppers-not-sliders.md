# Exact numbers in steps, not sliders

> **Reverted (22 Dec 2026).** Built, shipped in #203 and looked at, and the owner said the sliders
> are much better. All seven are sliders again. `Stepper`, `stepNum` and `Field group` stay as
> shared pieces (Weekly shape's `ShapeStepper` uses `Stepper`). Don't re-propose this.

Written against: b291983

## Evidence chain

- Surface: seven range sliders: onboarding pace; Goal pace; Goal protein g/kg lean; Macros carb
  split; the alcohol carb split on Add food; Today detail "Balance carbs & fat"; cycle length.
- Problem: each sets an exact number in fixed steps (0.05 kg, 0.1 g/kg, 10 %, 1 day). On a phone a
  slider can't be set to one of those by touch without nudging, and it looks unlike the rest of the
  app, which uses steppers (Weekly shape).
- Design evidence: DESIGN.md Page rules 2, "An exact number in fixed steps: Stepper (− value +).
  Never a slider". NN/g: use a slider only when the precise value won't matter; an input stepper
  is a two-segment control for small incremental changes. Apple HIG pairs sliders with a stepper
  when the exact value matters. Maersk's design system chose number inputs over sliders for
  precision.
- Owner: `ShapeStepper` (Weekly shape) is the pattern.
- Scope and affected surfaces: the seven listed.
- Uncertainty: ranges with many steps (today's shift was 80 steps of 10 kcal).

## Design decision

Pull the − value + cluster out of `ShapeStepper` as `Stepper`, and use it for all seven. Each end
greys out at its limit, the buttons are named for what they do ("Slower pace", "50 kcal more to
fat"), and the value lives between them, so the label above no longer repeats it. Today's shift
moves in 50 kcal steps (16 a side, about 12 g of carbs a press), because 10 kcal steps would make
a stepper tedious and the difference is noise. Everything else keeps its old step and limits.

`Field` gains `group`: it renders a `div role="group"` instead of a `label`, since a label passes a
tap on its words to the first button inside it, which would be −.

## Reuse

- `ShapeStepper` → now `ms-row` + `Stepper`.
- `stepNum(v, dir, step, min, max)` to step without float drift.
- Exemplar: Weekly shape (`design-plans/42`).

## Changes

1. `app/src/app.jsx`: `Stepper`, `stepNum`, `Field group`; the seven sliders replaced.
2. `tests/protein-target.test.js`: finds the protein stepper instead of the slider; new test that
   it moves 0.1 g/kg a press and stops at 3.1.
3. `tests/cohesion.test.js`: `stepNum`, `Stepper` limits and names, no `type="range"` left in
   `app/src`, `Field group`.

## Scope

- Inherit: onboarding, Goal, Macros, Add food (drinks), Today detail, Cycle.
- Verify: saved values outside a step (e.g. pace 0.53 from an older build) still show and step to
  the clamp.
- Exclude: number boxes for free amounts (grams, weights).

## Validation

- Product: set pace to 0.75 kg/wk in five taps from 0.5; shift today 100 kcal to fat in two.
- Interface: 44 px targets; disabled ends at 0.35 opacity; light and dark.
- System: one `Stepper`, no second variant.
- Repository: `npm test` → all pass.

## Stop conditions

- Stop if a range needs more than about 25 steps a side; then give it a bigger step, not a slider.

## Design documentation

- Recorded in DESIGN.md Page rules 2 (`Stepper`, `Field group`).
