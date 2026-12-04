---
name: build-page
description: Design and build a new or redesigned Macrosaurus page the way Weekly shape was made (design-plans/42). Use when asked to design, redesign, revamp or build a screen or feature UI in this app. Covers research, the canvas design, the page rules, building it in app/src, tests, screenshots and shipping.
---

# Building a Macrosaurus page

Weekly shape (design-plans/42) is the worked example of every step below. Read its
`00-README.md`, `01-redesign.md` and `02-functional-model.md` before starting a new page.

## The bar

The page must feel **simple, retro in the details, scientific but friendly**. The rules are in
`DESIGN.md`, and **Page rules** is the part that decides a page: anatomy, the control for each
choice, automation shown in place, words, only what applies, and the ship checklist. Tokens, type,
windows and components are the sections above it. Do not invent new tokens or components when one
exists (`Hero`, `Section`, `Row`, `RowToggle`, `Seg`, `ShapeStepper`, `Toggle`, `SubScreen`).

## 1. Research what it has to DO before what it looks like

- Find how the best apps in the space handle the same job, and note their **behaviour**, not their
  look. For Weekly shape that was MacroFactor (a fixed weekly budget; raise a day and the others
  drop), Carbon (unlocked days share evenly, locks, a floor) and Avatar (a coupled slider: rejected,
  because it hides who pays).
- Search with WebSearch `extended` for niche product behaviour; help-centre pages are the best
  source. Cite them in the plan.
- Add UX evidence (NN/g, Apple HIG, WCAG) and, for nutrition, the trial evidence. Never claim
  more than the evidence says.
- Write the result as a table: app | model | what we take. Decide the **model** (the rules the
  feature follows) in one numbered list before drawing anything. The user rejected two good-looking
  designs because the behaviour wasn't right yet.

## 2. Design on a canvas first

- Use `/design` (the Design artifact type). Make a 390 px interactive board of the page, with its
  logic in the board's `DCLogic` so every tap works, plus a board for any new rules.
- Draw from the app's real tokens: paper `#f6efe0`, card `#fffdf7`, ink `#241f2e`, bar `#5B4FA6`,
  gold `#F0B429` used once, IBM Plex Sans, Silkscreen for tracked numbers, notched 2–3 px windows.
- Show the user, take feedback and iterate. Expect "simpler", "more retro", "more playful".
- Before publishing a canvas file again, `list_files` it and compare sha256 with your local copy
  so you never overwrite an edit made on the server.

## 3. Write the plan into the repo

`design-plans/NN-name/`: `00-README.md` (the ask, the research, the decision), extra numbered
notes for each later round, and `before.png`/`after.png`. Add any new rule to `DESIGN.md` Page rules.

## 4. Build it

- The UI lives in `app/src/*.jsx` (one big `app.jsx`), and the maths in `app/engine.js`
  (UMD, exported at the bottom). Persisted shape migrations are in `app/store.js`.
- **Back-compat first.** Saved data must read as it did: put new behaviour behind a flag written
  only by new edits (the way `cycling.flex` is), and extend any dated history snapshot (for
  example `pendingCyclingChange`) with the new fields, so a day already eaten never changes.
- The patterns this app uses for a page:
  - The hero is the subject drawn as itself, and tapping it opens an editor in place.
  - Each option is **priced** (shows the number it would give).
  - An option the data can't take is **dimmed with the reason under it**, never capped after the fact.
  - Every change gets **Undo**: a bottom bar with the message and an Undo button that writes the old
    value back. Never a confirm dialog.
  - What the app moved on its own is pale and labelled with how much. What you set is solid ink.
  - One sentence names who pays, with real figures.
  - Hooks go at the top of the component, never inside the IIFEs in its JSX.
- `node build.mjs` builds `index.html` and stamps `sw.js`, and both are committed.

## 5. Test and look

- `npm ci` once per session, then `npm test`. Every test must pass. Add a `tests/<feature>.test.js` that
  pins the model (engine), the helpers and the screen text and aria (`render` from
  `tests/helpers/app.js`). When a test pinned old wording on purpose, update it and say why.
- Screenshot the real build: `node tools/shot.cjs /path/out.png 'Progress|^Weekly shape|^Some button'`
  (each tap is a regex on a button's text or aria-label; add `dark` for the dark theme). Look at it
  before claiming it works. Check 44 px targets, both themes and every state in the Page rules
  checklist.

## 6. Ship

Commit to the session branch, push, and open or update the PR. Merge **only when the user
says so**: squash-merge with `gh api -X PUT repos/{owner}/{repo}/pulls/{n}/merge -f merge_method=squash`.
Vercel deploys `main` automatically. Confirm with the commit's statuses or deployments
(`gh api repos/{owner}/{repo}/commits/{sha}/status`).
