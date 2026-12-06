# 46 · Start menu: expand in place, then open

## The ask

On Today's menu (Training / Weight / Recovery) the lines "feel like they should expand, then we could
click somewhere obvious to go to a new menu". The question was what the UX research says about doing that.

## What was wrong (design-plans/44 B)

- **Select, then confirm.** The first tap only moved the ▶ cursor; a second tap opened. That is a
  game pad's model (d-pad then A). On a touch screen the first tap reads as dead, which breaks NN/g's
  "match between system and the real world" heuristic.
- **No information scent.** Lines carried a name and nothing else, so you couldn't tell if opening one
  was worth it.
- **Detail far from its line.** The description sat in a strip at the window's foot. People read the
  line they're looking at, not a separate region (proximity; NN/g eye-tracking).

## Research

| Source | Finding | What we take |
|---|---|---|
| NN/g, *Progressive Disclosure* (Nielsen 2006) | Show the main information first and the rest on request; past two levels people get lost | Expand → Open is two levels. A peek never holds its own expander |
| NN/g, *Accordions on Mobile* | Good when people need one or two sections; the whole header should be the target; keep the header in view | Whole line is the target; one open at a time; panel opens under its line |
| Apple HIG (disclosure / lists), Material (lists) | A › chevron means "go to another page"; a caret means "open here" | Down/up caret on lines that expand, › on lines that open, never mixed |
| Porter, *Testing the three-click rule* | People don't mind taps; they mind taps that reveal nothing | A line gets a peek only when its facts answer the usual question |
| WAI-ARIA Authoring Practices, Disclosure | `button` + `aria-expanded` + `aria-controls` | Done; pinned in tests |

## The model

1. One tap always does something.
2. A line **with** a `peek` expands in place: caret down → up, `--sunk` fill, the ▶ cursor marks it.
   One line open per window; a second tap closes it.
3. The open panel holds a `Peek` (two to four facts, an optional sentence, at most one quick action
   that does something *other* than opening the page) and always ends on one full-width `Open X ›`.
4. A line **without** a peek opens at once behind a › chevron.
5. Every line shows its detail under its title (up to two lines). The foot strip is gone.

## Today

| Line | Figure | Peek | Open |
|---|---|---|---|
| Training | sessions left this week | next session, sessions to go | Open Training |
| Weight | kg down (or kg today) | started, goal, milestones, next-milestone line; **Weigh in ›** when one is due | See your progress |
| Recovery | (none) | last night, readiness, steps, or an invitation | Open Recovery (the sheet) |

Training's peek has no quick action on purpose: "Start Lower B" would have gone to the same place as
Open Training, which is a redundant control. Add one once Today can start a session directly.

Every other menu (Progress, Train, Cook, You) has no peeks yet, so its lines now open on the first
tap, with their detail under the title. Adding a peek to one is a single prop.

## Screens

`before.png` · `after-closed.png` · `after-training-open.png` · `after-weight-open-dark.png` ·
`after-checkins.png` (a menu with no peeks).

The canvas step from `build-page` was skipped: the change is to interaction, not layout, so it was
reviewed on the real build.
