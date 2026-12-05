# 42 / 01 · Weekly shape, redesigned around one chart

Feedback on the first pass (`after.png`): the page bolted new controls onto the old layout. It had
dark-era tile buttons, presets as a grid of boxes, three sliders, a 13-tile date row doing two jobs,
and five captions. Rebuilt on DESIGN.md's primitives and the research in `research.md`.
Screen: `after-redesign.png`.

## Structure (top to bottom, one idea each)

| Block | Primitive | Why |
|---|---|---|
| **Your usual week**: Mon→Sun bars, dashed line at your usual day, week total pinned | `Hero` (the one window) | The shape is the screen's subject. A bar is the day's number. Solid ink means a day you set. Pale with its share on top (`−201`) means a day the week moved to balance it. That shows ownership and the automation in place (research: automation surprise) |
| Day picker: tap a column → *Every Saturday*, five levels each with its own number | segmented control inside the hero | Discrete named steps beat sliders on touch. Each step is priced before you choose (recognition over recall). Tap targets are 52px |
| Who pays: one sentence | text under the hero | Names each figure when days differ |
| **Start from**: presets | `Section` + `Row`s, mini-week icon, tick on the active one | Presets are what most people use (defaults research). Rows are the app's list idiom, and each row's detail line gives its real numbers |
| **Day sizes**: only the sizes in use | `ShapeStepper` rows (− value +) | Exact 5% steps, no slider to fumble on a phone, and each press lands visibly on the chart |
| **This week, day by day**: the dated row | `Section`, plain cells | The same week as it lands (eaten days locked, evening out, trips). Tapping a date selects its weekday in the chart. During a trip this block moves to the top, because it is the editor then |
| **Evening out** | `Section`, `RowToggle`, `Seg`, stepper | Same settings. The cap is a stepper, not a slider |

## Rules kept

Days already eaten never move, trips keep their own big-day editor, sizes only appear once a day
uses them, and nothing is told apart by colour alone (words, ▲/▼ marks, height).
