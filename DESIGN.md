# DESIGN.md · Macrosaurus

Status: approved 2026-10-08 (35-reset). Impeccable and every later design pass read this file first.
In the app the tokens live in `app/src/styles.css` and the primitives in `app/src/app.jsx` (AppBar /
`MobileHeader`, `BottomNav`, `Hero`, `PipMeter`, `Row`, `Section`, `Dialogue`, `Menu`, `Sheet`, `Seg`,
`Btn`, `Toggle`). The approved mockup is `design-plans/35-reset/mockups-full/`.

## World

A Game Boy Color / GBA game that tracks your food and training. The pixel identity comes from a
few exact details: notched windows, HP meters, a ▶ cursor, pixel numerals for the numbers you track,
and the sprites. It does not come from styling every element. Everything else is calm: start-menu windows on
warm paper, readable sans text, and one hero per screen.

Mode: Operate (app UI). The brief beats Impeccable's taste rules where they conflict. The one case
today is Impeccable's `cream-palette` flag on the paper page.

## Colour

The palette is unchanged from `app/src/styles.css`. One value changes: the page goes from grey to
paper.

| Token | Paper | Dark | Use |
|---|---|---|---|
| `--page` | `#f6efe0` (was `#e7e3da`) | `#050507` | the page |
| `--card` | `#fffdf7` | `#0c0c11` | windows, sheets, fields |
| `--sunk` | `#efe6d2` | `#14141b` | an inset strip (the "left today" banner, the rest timer) |
| `--ink` | `#241f2e` | `#e8e8ea` | text and every frame |
| `--muted` | `#6b6459` (5.1:1 on paper) | `#8b8b98` (5.8:1) | secondary text |
| `--bar` | `#5B4FA6` | `#000000` | top bar, tab bar |
| `--bar-on` | `#FFD05E` | `#3DFF62` | active tab label on the bar |
| `--gold` | `#F0B429` | `#3DFF62` | the A button and the + only. **Never used as text** |
| `--link` | `#4c4196` | `#3DFF62` | links, row icons, the ▶ cursor |
| macros (fill) | P `#C7472F` · C `#3D6FB4` · F `#E0A21B` · kcal `#2E7D6B` | P `#3DFF62` · C `#35E0E8` · F `#FF4FD0` · kcal `#3DFF62` | meters only |
| macros (text) | P `#A93826` · C `#2F5E9E` · F `#7a5600` · kcal `#1F6153` | same as the fills | numbers and labels |

Rules:
- Paper must read as paper: light and warm, never grey. Dark keeps the app's neon on black. The
  two themes share structure, not palette.
- Gold appears once per screen: the primary action (or the + in the tab bar). When a screen has its
  own gold A button (Start, Check in, Save, Try free), the tab bar's raised button steps down to B,
  cream with the ink ring; it is gold only where nothing else is (design-plans/49 note 02). This is
  automatic: `Btn` marks its gold tier `.ms-a`, and styles.css reads the page for it.
- On paper, text never uses a fill colour (gold, macro hues, bar purple). The audit checks this.
- Body text contrast is at least 4.5:1 on whatever is painted behind it, in both themes.
- No glows, no gradients, and no diagonal offset shadows. The dark hero keeps its neon frame but
  loses the bloom.

## Type

| Role | Face | Size / weight |
|---|---|---|
| UI and prose | IBM Plex Sans | 15/400 body · 13 secondary · 12 meta · 11 tab labels (the floor) |
| Headings | IBM Plex Sans | 15/700 section · 17/600 app bar title · 20/700 sheet title · 24/700 onboarding and step titles |
| Tracked numbers | Silkscreen | 48 hero figure · 22 / 32 large figures · 14–16 inline figures |
| Buddy name | Silkscreen | 13 on the dialogue box |

- Nothing is smaller than 11px.
- Silkscreen is only for numbers you track (kcal, grams, kg, sets, timer, amber) and the buddy's
  name. It is never used for a label, button, unit or sentence. Units such as "kcal", "g", "kg"
  and "min" stay in Plex beside the figure, because Silkscreen capitalises lowercase letters.
- Sentence case everywhere. No uppercase eyebrow above a heading.

## Shape

- **Window**: square corners notched by a 2px ring drawn on four axes (`box-shadow` 0/±2px
  only). That gives the GBC window's missing corner pixel without any diagonal shadow. The **hero**
  window has a 3px ring plus a hairline inner frame. Each screen gets one hero window, plus at most
  one dialogue box.
- **Start menu** (`Section menu`, which every `Row` inside it becomes a line of): a group of
  choices is one 2px notched window on `--card`, like pressing Start. It has a 15/700 heading with one
  optional link on the right ("Schedule"), then one line per choice, at least 56px and split by a
  dotted hairline: a 24px pixel icon, a 16/600 title with its 13/400 detail **under it**, an optional
  figure (Silkscreen number with a 12px Plex unit) and a trailing glyph. **One tap always does
  something** (design-plans/46):
  - A line with a `peek` **expands in place**. Its trailing caret points down when closed and up when
    open. One line is open at a time, and a second tap closes it. The open line gets `--sunk`, and the ▶
    cursor marks it. Under it sit the `Peek`: two to four label/value facts, an optional sentence and
    at most one quick action. The panel always ends on one full-width `Open X ›` button.
  - A line without a peek **opens at once** and ends in a › chevron, like a plain row.
  - Give a line a peek only when the facts answer the question most people open it for; otherwise
    expanding just adds a tap. Never put an expander inside a peek: two levels at most.
  - The line is a `button` with `aria-expanded` and `aria-controls` naming its panel. There is no
    description strip at the foot any more, and no select-then-confirm.
- **Plain rows** (a `Row` outside a menu) sit on the page between 1px hairlines for lists of things,
  not choices: diary entries, history, lifts. At least 56px, leading 24px icon, 15/600 title, 13/400
  detail, trailing value or chevron.
- **Section** (plain): a 15/700 heading over a 2px ink rule, with one optional link on the right.
- **No card inside a card.** Scenes, sprites and charts count as art, not cards.

## Components

| Component | What it is | Replaces |
|---|---|---|
| `AppBar` (root) | 52px purple bar. The green-spotted egg logo (44px target) sits at the left with the context beside it (date, block name, "Food", "Progress"). Chompers walks the empty lane and opens Chompers' profile when tapped. The gear opens You. Before hatching, the egg wobbles in the lane instead | `MobileHeader`'s wordmark, the "PLAY ›" chip, the streak chip |
| `AppBar` (sub) | Back arrow, a 17px title, and one optional action (icon or gold text) | `SubHeader`, `PageBar`, floating "‹ Back" links |
| `TabBar` | Today · Food · **+** · Train · Progress. 11px Plex labels; the active tab gets `--bar-on` plus a pixel ▶ before its label. The + is the gold A button, raised | the 9px Silkscreen tab labels |
| `Hero` | The one window per screen | `Panel`, `hero-card`, `pixel-box` blocks |
| `HP` | A segmented meter: ink frame, real cells (default 20, 10 for macros) with a two-tone fill that has a lighter top row. Fills to the nearest cell | `PipMeter`, the bar charts on Food |
| `Dialogue` | The buddy's one voice. A small scene (ground line, dunes, a cactus) with the sprite standing in it, a "!" / "?" / "♪" emote, and below it a wide window. The window has a pixel speech tail pointing at the sprite, the name in Silkscreen with the mood beside it, a 15px line, and either a ▶ menu of answers or a blinking ▼. The same pattern is used on Today, check-ins, session done, onboarding, Talk, milestones and hatching | the buddy card, the buddy strip, "ASKS" tags, kicker-plus-title pairs |
| `MiniDialogue` | The same box at 48px with a side tail, for the one place a sheet needs the buddy (Premium) | — |
| `Menu` | Rows of answers, each 44px or more. The selected answer shows the ▶ cursor (a 4×7 pixel SVG) | button pairs, choice cards |
| `Section menu` / `Row` / `Peek` | The start menu, see Shape. `Peek` is what an open line shows. Every group of choices (Today, Progress, Train, Cook, You) | `SettingsRow` lists, the Train "More" rows, `CardHead` strips |
| `Row` (plain) | A list item, see Shape | diary entry cards |
| `Sheet` | Rises from the bottom: a 3px ink top edge, a grab handle, a 20px title, a close button, and a sticky footer for the one primary action | `Sheet` (kept, restyled) |
| `Seg` | A window with segments; the active one is filled ink (paper) or neon (dark) | `Pill`, `Seg`, the LEFT/EATEN switch, log-sheet tabs |
| `CameraScreen` | Every camera in the app (`app/src/camera.jsx`, design-plans/52): the bar, the picture with four pixel corners, the buddy's one line, then the gold shutter with a way out each side and the cost under it. The corners go gold round a barcode. While it reads, the picture holds still and the only control is Cancel | the black camera screens |
| `Chip` | A 44px soft-ring button with an icon, for log routes and filters | — |
| `Btn` | **A**: gold fill with an ink ring, once per screen. **B**: cream with an ink ring. **Text**: `--link`, 44px target | `pixel-btn` variants |
| `Field` | A cream window, 52px tall, focused with a 3px `--cursor` ring. It can hold buttons inside (barcode, mic, camera, import) | the input styles |
| `Banner` | A `--sunk` strip for live context inside a sheet ("Left today", rest timer) | — |
| `ChartStrip` | The `--sunk` strip at a chart's foot, under a 2px ink rule. Idle, it says how to read the chart; tapped, it reads the point (a Plex day, a pixel figure, a Plex unit, one sentence). `aria-live` | floating tooltip boxes over the plot |
| `.ms-chart` | A chart's window: a question title, its answer, a priced `Seg`, the plot and a `ChartStrip` | chart cards with a caps label |

## Icons

One family, authored in `tools/pixel-icons.py` (then `node tools/gen-px-icons.mjs`): a 12×12 cell grid drawn at 24px (2px cells) or 48px, with a one-cell
outline, square joins and solid fill only for small marks. It has 57 marks, covering navigation,
logging, body and plan, Cook, training, and buddy/Play. The family is drawn for Macrosaurus; its
outline weight follows pixelarticons (MIT) so either can fill a gap. It is rendered as inline SVG
`<symbol>`s with `shape-rendering: crispEdges` and `fill: currentColor`. Every icon sits on a
44px target or beside a label; there are no icon-only actions without an `aria-label`.

## Motion

- Chompers' walk cycle (6 frames, 0.8s) paces the bar lane over 9s and turns at each end.
- The idle, talk and cheer sprites loop in the dialogue scene. The emote bobs and the ▼ blinks.
- State changes take 150–250ms ease-out. No bounce or elastic.
- `prefers-reduced-motion` stops every loop. The sprites hold frame one.

## Content budget (every tab root)

One primary job. One hero. At most 3 secondary sections of at most 4 rows, then "All …". At most one
buddy prompt. At most one sentence of help at rest. No card inside a card. Every control is 44×44
or larger. Each number appears once per screen. Today and Food both lead with *left*; the Food diary shows eaten as secondary text (36-after-reset/01). See `design-plans/35-reset/01-direction.md` §2.

## Chompers' box and the valley (design 48)

Added 2026-12-21 with design-plans/48 (notes 04–08).

- **One box on every tab root**, under the hero (`TabBox`; on Home, `BuddyLine` in the living
  valley). In order: who, one line (two at most), the answers with the likely one first and priced,
  then the type, talk or snap row (`useBoxTalk`'s input). It asks only what's due: Home the weigh-in or the
  meal in its window, Food the first empty slot, Train a session whose day has passed, Progress the
  check-in. With nothing due it is the line and the input. "Not today" is a full answer. Anything
  that counts gets Undo.
- **Local first.** The box tries your own foods, saved meals and words (`Talk.localMatch`) before
  the model. Those are free; the free plan keeps 10 AI logs a month (`FREE_AI_MONTHLY`), so Premium stays the way to log by photo freely.
- **The valley is the streak.** Water is days logged in the last 7 (dry, trickle, pool, stream,
  river); plants and neighbours are all-time days (7, 30, 90). A rest (pause or diet break) holds
  it. No streak counts, freezes, bond hearts, Amber, shop or fight on screen.
- **Growth is total active days** (stages at 1, 7, 30, 90, 180) and never shrinks. It lives in
  Chompers' profile with the field notes, outfits (opened by active days) and Words I know.
- **You talk in the box, never in a chat window** (`app/src/box-talk.jsx`). It is built from the
  app's own parts, not chat parts. What you sent is a quiet quote at the top, and Chompers' line is
  under it. What it read is shown as diary `Row`s with a pixel kcal. The meal is a `Seg`, and the gold
  A button says what it does ("Add to lunch · 565 kcal"). "Change amounts or foods" opens the full
  review. Once it's added, the talk closes, the box goes back to its question and the app's Undo bar
  says what was added. The box's ✕ closes a talk. A food you've logged before matches by name at the
  amount you last had, for free.
- **Each box has one job and shows how to do it** (round 10, design-plans/48 note 10). Home and Food
  log food: the field says "What did you eat?", and the next empty meal the way you usually have it
  is offered as a priced tap. Train and Progress only answer (`mode: 'ask'`): nothing typed there is
  read as food, and there is no camera. Train has no box (round 11): asking is "Ask Chompers" in
  More, and a session is logged in the player. A talk shows Read › Check › Add and "Nothing's added until you
  tap the gold button"; every error offers a next step. While
  the box asks for a number (the weigh-in), the type row hides: one input at a time.
- **One ask per thing** (design-plans/49 note 01). When the box asks something (the check-in on its
  day), the page around it doesn't ask again with a button: the row that also names it is a plain
  row that opens the same thing.
- **Each piece gets one home** (round 11, design-plans/48 note 11). Home shows one number, one
  character and one question. Anything that explains the number is a quiet line under it in the
  valley (the day's adjustment, "Day closed · Reopen"); tap for why. Anything that asks you something
  is Chompers' question in the box, one at a time: weigh-in, then the check-in on its day, then the
  meal that's due, then "Done for today?" after 19:00. Places to go are rows in one hairline card;
  only the talk box gets the 2 px window. Train has no box: Chompers' note is a line inside the
  session card with its answers as text buttons, and "Ask Chompers" is a row in More. The bar's
  Premium pill shows only while something is time-limited.
- **The tab bar's gold button is snap and talk.** A tap opens the smart camera. Holding it listens
  ("Chompers is listening", the words as they come); letting go sends them to the box on screen,
  letting go having said nothing opens the camera, and sliding off cancels.
- **Home (R7Home).** kcal left sits in the valley's sky with "eaten of" under it, the macros are a
  strip under the band, then the box, then one card with the valley, Next and Recovery.

## Add to home screen (design 56)

On a phone, until it's added: a full screen once a day (`InstallGate`), one `--sunk` line at the top of
Home with no ✕ (`InstallStrip`), and a row in You. Steps are written per browser in `installSteps`;
never show one browser's taps in another. The browser's own glyphs are drawn as the phone draws them,
which is the one exception to the pixel icon family. It never covers a sheet or a live session.

## Page rules

Added 2026-12-04 with design-plans/42 (Weekly shape is the worked example). The sections above
set tokens and parts. These rules decide **what goes on a page, and in what order**.

**The feel.** *Simple*: one thing per screen, about a phone and a half long; if a sentence has to
explain a control, the control is wrong. *Retro in the details*: pixel numbers, notched windows, pip
meters, the ▶ cursor and the buddy, on top of modern spacing, type and touch. *Scientific but
friendly*: exact numbers and claims backed by evidence (one ⓘ line can name the source). The buddy
says it in plain words, cheers you on and never scolds.

**1. Anatomy, in this order.** App bar (back, name, at most one action) → one line of intro, only
if the name doesn't say it → **the hero**: the page's subject drawn as itself and editable in place,
one per screen → starting points (presets as menu lines, active one ticked) → at most one buddy box (what just happened and why, two lines) → settings that apply now →
detail or forecast as one row that opens it → secondary features as one row each, with their state
→ at most one reassurance line at the foot.

**2. Pick the control from the choice.**

| The person is choosing… | Use |
|---|---|
| 2–5 named options | `Seg`, each option showing the number it would give |
| A few exact steps, each one priced (Weekly shape) | `ShapeStepper` (− value +, ends grey out at the limits). In a `Field`, pass `group` so a tap on the words doesn't press − |
| A value along a range (pace, protein g/kg, carb/fat split, cycle length) | Slider, with the value in the label. The owner preferred sliders here over steppers (design-plans/49 note 03) |
| On or off | `RowToggle` |
| A starting point | `Row` with an icon of its result and a tick |
| One item of a set (a day, a set, a meal) | Tap it in the hero; its editor opens in place, under it |
| A setting with its own sub-options | A row with its state that opens a sub-page |

**3. Show what the app did on its own.** Anything that moves without being touched shows how much,
in place ("−201" over a rebalanced day). What you set looks different from what the app set (solid
vs pale). Name who pays for a trade-off in one sentence with real figures. Price each choice before
it is made. When a request is capped, say so where it shows, with the reason.

**4. Words.** Each idea said once, next to its control. At most one sentence of help per block: a
second becomes a row or a sub-page. Neutral about food: high and low, never "cheat", "earned",
"make up for". Talk about what people see ("your usual week"), not how it's built ("rhythm",
"window").

**5. Only what applies.** A control appears once there is something for it to act on. Settings for
the selected thing sit with it. An option that can't be used now stays visible, dimmed, with the
reason underneath. The page should fit in about two phone screens. Anything longer becomes rows.

**6. Behaviour.** Learn what the feature must *do* from the best apps in the field before drawing
it. Hold the thing people care about fixed and say so (the week's total: "always"). Let them pin
what they don't want moved (keep a day steady). Undo instead of confirm: every change says what it
did, with an Undo. Refuse a choice the data can't take before it is made, never after.

**7. Before a page ships.** Draw every state: empty, one, many, capped, away or paused, and a day
already eaten. Check at 390 px in both themes, measuring targets and contrast rather than
eyeballing them. Every control has a spoken name with its value ("Every Saturday: very high,
2,906 kcal").

**8. Charts.** Added 2026-12-05 with design-plans/45. Every chart has the same five parts.
(1) The title is a question ("Am I getting stronger?"); a pixel figure answers it, and one line says
what that means against the plan. (2) Ranges and measures are a `Seg` priced with what each gives,
dimmed with the reason when the data can't fill them. (3) The plot fits the job: a line on a fitted,
round-numbered axis for what drifts (weight, strength); bars from zero against a dashed target for
daily amounts; a shaded band for your usual (the middle half of the last 4 weeks, only from 7 days).
Unlogged days are gaps, never zeros. (4) Tap, drag or arrow keys read a point into the
`ChartStrip`, with a 2px `--link` cursor on the plot; nothing floats over the data. Each bar is a
button with its value in its name. (5) Only a personal best is gold. Pixel figures stay ungrouped
(their comma reads as a point) and units are Plex.

**9. Train.** Rewritten 2026-12-22 with design-plans/51: the logbook. (1) A session is a page of a lifter's
book: a margin line, last time in pencil, today in ink, one line a set. The Train page, the finish page and
last week are the same page (`LogRow`). Never a second picture of the same thing. (2) The line is the input.
Weight and reps are changed on it, and the one gold button says exactly what it will write ("Write in 22.5 × 9").
(3) Ink is done, green is better than last time, pencil is the past; nothing is red. More weight for fewer
reps than the range asks is not better. (4) The dinosaur walks your rest to the flag. It never lifts, and it
says one thing at a time. (5) Every lift is a numbered tab: go ahead, come back, nothing is lost. (6) A weight
is whatever the machine shows, to two decimals; never round it to 2.5, and prefer one used on it before.
(7) A lift has one question on it at most, in the page, asked once. (8) Correct by tapping what is written, and
Undo, never a confirm. (9) A live session keeps its button and its rest clock in view down to 320 by 560.
(9a) **Change** sits beside the lift's name in every state and opens one sheet: photograph the
machine, search every lift, then the plan's options, your machines and the same job, each with what you last
lifted. Leaving a lift for later is one tap at the foot. An either/or in the plan is one frame cut in two.
(10) A machine's name is maker, then lift ("Prime leg curl"), from `Training.styleName`. AI picks from our
list and never writes a name.
(11) The plan's sets are the page: "Set 2 of 3" by the button, "3 sets, as planned" under the lines with one
minus and one plus. Nothing else on the page asks for another set. (12) Rest is on the stage after every set, and
the session's own time is beside its name. (13) A new best turns the stage gold for six seconds: what it was,
what it is, the dinosaur cheering, then back to the rest. (14) The dinosaur's second line is one fact or one cue,
from your own book: how far under your best, the reps that would beat it, or the lift's own cue. (15) Order is
changed by dragging in All lifts. (16) You are on a session until it is finished or past half done: opening a plan
is not doing it (`Training.sessionState`), and what you finished today stays in front of you today.
(17) It is read at arm's length: second-tier text is at least 7:1, rules are visible, a live session has the
purple bar every page has, and the one row you are on is tinted with its number and steppers in solid purple.
Gold stays for the one button; the outlined pair is for how many sets. (18) One or two warm-ups, never more.
(19) The programme's name and **Switch** stand at the top of Train. Programmes is one list: running now, run before,
new to you. Its preview starts it, and switching is undone, never confirmed (design-plans/55).
