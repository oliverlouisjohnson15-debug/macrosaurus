# 47 · Eating out: forecast from the menu, settle from the plate

## The ask

> Improve estimating while dining out: take a photo of the menu **or enter the menu item**, then upload
> a photo of the food when it arrives to improve accuracy. Plan it, and the gains across the
> estimation feature as a whole.

Built on 2026-12-20: see **Built** at the end for what shipped and where it departs from the plan.

## What exists today

Most of the plumbing is already there. The gap is in what carries over from one step to the next.

| Step | Where | What it does |
|---|---|---|
| Read a menu | `MenuTab` (`app/src/app.jsx` ~17354), `menuIdeasRequest`, `MENU_IDEAS_PROMPT` (`prompts.jsx`), `app/menu.js` | Photos (1568 px), PDF, pasted text or a link (`menu-fetch`). Returns 6–8 dishes, ranked on the device by Fits / Protein / Lightest. Each dish has `description`, `source: published/estimated`, `kcal_low/high`, `tweak` |
| Price one dish | `priceOne` in `MenuTab` | One call for a dish from the browse list, with the name, the menu's description, section, price and place |
| Confirm and log | `AiConfirm` → `addEntry` | Logs `source: 'ai_estimate'` with `name, qty_label, computed_macros, nq` |
| Settle from a photo | Diary → entry → **Update with a photo** → `PhotoUpdateSheet` (~17874), `applyPhotoEstimate` (~16032) | Re-estimates from up to 3 photos, using `E.priorEstimateBrief(entry)` as the prior. Replaces the entry, with an Undo |

## What's wrong

1. **The menu's knowledge is thrown away at logging.** `addEntry` keeps the name and four numbers.
   The restaurant, the menu's description ("served with skin-on fries and garlic aioli"), the
   section, the price, whether the figures were **published**, and the kcal range all go. When the
   plate photo comes, the model gets `"Chicken katsu curry": 780 kcal…` and nothing else.
2. **The settle prompt treats every forecast as a guess.** It says "work out the portion and the
   components from the photo rather than from those figures". For an *estimated* independent dish
   that's right. For a **published chain item** it's wrong: the chain figure is measured, and a photo
   should only move it for something visible (a side added, half left, extra cheese).
3. **The plate step is hard to find.** It sits inside the entry's edit sheet. The only hint is one
   line of small print on the menu results ("open it in your diary and tap Update with a photo").
   Nobody is going to remember that when the food arrives.
4. **"Enter the menu item" has no direct route.** If you already know what you're ordering, the Menu
   tab still wants the whole menu and returns a shortlist of 6–8. Typing one dish into the paste box
   gets you a shortlist built round it, or a "could not read the menu" note.
5. **Nothing is learned.** Each plate photo is a labelled pair: the forecast and what turned up. We
   track `was`/`now` in analytics, but the app never reads it back. The second time you order the
   katsu at the same place, it is forecast from scratch.
6. **The menu prompt is never measured.** `tools/calibrate.mjs` measures `AI_PROMPT` only.
   `MENU_IDEAS_PROMPT` has no calibration group, so a change to it is a guess.

## Research

| Source | Finding | What we take |
|---|---|---|
| [MDPI *Nutrients* 2025, ChatGPT-5 across escalating context](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12655113/) | Accuracy rose a lot with ingredient and preparation context. Taking the image away, even with the context kept, made it worse | Menu text and plate photo are each worth something, and together worth more. Send both to the settle call |
| [Virginia Tech 2025, multimodal LLMs for nutrition](https://vtechworks.lib.vt.edu/items/b67c2a61-f283-41ba-9602-9798306b9529) | GPT-4o calorie error fell from about 51% (image only) to about 29% with per-ingredient mass. Total mass alone was the single strongest cue | Portion is where the error is. The photo's job is portion. The menu's job is composition |
| [arXiv 2511.11705, image–text pairs](https://arxiv.org/pdf/2511.11705) | Paired text measurably improves image calorie estimates | Same direction. We don't claim a number for our own case until we've measured it (B2) |
| [Turku thesis, menu as context](https://www.utupub.fi/bitstreams/28c52bb8-6313-4b7f-a0ca-3056ef0ea250/download) | Without grounding context, both models erred a lot. Tested a daily restaurant menu as context | Supports carrying the menu into the photo step. I couldn't read its menu result, so we claim nothing from it |
| `tools/calibrate.mjs` (ours) | Bias (MPE), not imprecision, is what breaks the adaptive engine | Every change here is judged on signed error, and the menu prompt gets measured too |
| Menu AI, MenuCalories, PlateAI, CalNote ([App Store](https://apps.apple.com/us/app/-/id6753956566)) | Menu scanning and plate photos are offered as **separate** tools. None that I found says it settles a menu forecast with the plate | The link between the two is the thing nobody else does. Make it the point of the feature |

None of the evidence measures *menu forecast → plate photo* directly. B2 is how we find out for ourselves.

## The model

1. **A menu pick is a forecast.** It's logged at once, so the day is right even if the person never
   takes the photo. It shows as a forecast until it's settled.
2. **The menu decides what the dish is. The photo decides how much.** The settle call gets both,
   and the prompt says which one wins for which question.
3. **Published beats the photo, except where the photo shows a difference.** For a chain item the
   photo adjusts the measured figure: extras, missing parts, leftovers. It never re-derives it.
4. **Ask once, at the right moment.** We ask for the plate right after the pick, and the forecast
   marker stays in the diary. No push notification, no nagging.
5. **Your plates beat the model.** A dish you've settled before, at the same place, is forecast from
   your settled figure, and labelled as yours.
6. **Undo, not confirm.** Settling replaces the entry with one Undo, as it does now.

## Part A · Menu to plate

### A1. Keep the menu's context on the entry (`est_ctx`)

- New pure helper `MenuIdeas.contextFor(dish, { place, section, price, menuRead })` in
  `app/menu.js` returns a small object:
  `{ v: 1, kind: 'menu', place, dish, description, section, price, published, kcal_low, kcal_high, tweak, forecast: {kcal, protein, carbs, fat}, at }`.
  Strings are capped (description 240 chars). No images: entries sync in the `user_state` blob.
- `MenuTab` attaches it to the item it hands to `onPick`, for both shortlist picks (`choose`) and
  browse picks (`priceOne`). `addEntry` copies `item.estCtx` to `entry.est_ctx`.
- `refine` in `MenuTab` keeps the context but updates `forecast` to the confirmed figure.
- **Itemised logs don't carry it** in v1. A menu dish logs as one entry by default (`preferOne`).
  If someone splits it into parts, they've already decomposed it, so the plate step isn't offered.
- **Copies drop it.** `dup`, Copy to… and Save as meal strip `est_ctx`, because a copy isn't the meal
  that's about to arrive. Do this in one helper used by all three.
- Back-compat: an optional field, so no migration. Entries without it behave exactly as they do now.

### A2. "I know what I'm ordering": one dish, straight to the confirm screen

- In `MenuTab`, under the place field, add a single-line field **"Or just the dish you're having"**.
  Filling it and tapping the main button calls `priceOne({ name: dish }, '')` with the place. That
  skips the shortlist and goes straight to `AiConfirm`.
- If a menu photo is attached as well, send it with the single-dish call. Then the model can read
  that dish's description off the photo ("the katsu, it's on the left page"). This is a small change
  to `priceOne`: today it passes `[]` for files.
- The button label follows what's filled in: **Read the menu** or **Price this dish**. Only one main
  action is shown (DESIGN.md Page rules §1, §5).

### A3. Ask for the plate when it matters

- **At logging:** the toast for a menu pick swaps its second action from *Adjust* to
  **Snap it when it comes**. Tapping it opens `PhotoUpdateSheet` straight into the camera.
- **In the diary:** an entry with `est_ctx` and no `photo_updated_at` shows a pale **Forecast** tag
  and a camera glyph on its row. Tapping the glyph opens the settle sheet directly, not the edit
  sheet. Once it's settled, the tag goes. This is Page rule §3: what the app guessed looks different
  from what was measured.
- **On the Menu tab:** if today has an unsettled menu forecast in this meal, the tab opens on one
  row, *"Your katsu curry here? Snap it"*, above the menu inputs.
- The menu results' small-print line (~17756) changes to the same idea in fewer words.

### A4. A settle prompt that uses both

- New `E.settleBrief(entry)` in `app/engine.js` (pure, tested), next to `priorEstimateBrief`. When
  `est_ctx` is there it adds: the restaurant, the menu's own wording, the section and price, and
  whether the figure was published.
- `PhotoUpdateSheet.ctx()` branches on what it's settling:
  - **Estimated menu dish:** "The menu says it is: …. Use that for WHAT is on the plate and how it
    was cooked, including fats the description names. Use the photo for HOW MUCH, and for anything
    on the plate that isn't in the description."
  - **Published chain dish:** "This is [chain]'s published [item] at N kcal, which was measured.
    Start from it and adjust only for differences you can see: an extra or missing component, a
    visibly bigger or smaller portion, or food left on the plate. Name each adjustment."
  - **No `est_ctx`** (any other AI estimate): the current wording, unchanged.
- `cofidRefHint` and `personalNumbersHint` get the menu description as well as the name, so the UK
  food tables match more of the parts (B3).
- **Restaurant plates aren't 27 cm.** Add one line for menu settles: "Restaurant plates and bowls
  vary in size; scale from cutlery, glasses or the table setting before the plate."
- **Keep the billing signature.** `featureOf()` in `supabase/functions/ai-proxy/index.ts` classifies
  by prompt text. The settle call still sends `AI_PROMPT` as `cacheText`, so it stays `'meal'`. Add
  a test that pins this.

### A5. How much was eaten

Leftovers are a big real error that a photo taken *before* eating can't see. The settle confirm screen
already has the portion control. For menu settles only, lead it with a `Seg`:
**All of it · Most · About half**, priced in kcal (Page rule §2). It defaults to *All of it*. A second
photo of the plate afterwards also works: the prompt already allows up to 3.

### A6. States to draw (build-page step 2, before building)

Menu tab with an unsettled forecast · one-dish field filled · toast after a pick · diary row as a
forecast · settle sheet (estimated dish, published dish) · settle confirm with the eaten `Seg` ·
diary row once settled · settle failed (offline). Light and dark, 390 px.

## Part B · Gains across the estimation feature

### B1. Your plates come first

- `E.platesMemory(log_entries)` builds a map keyed by place + `E.foodNameTokens(dish)` from
  entries whose `est_ctx` has been settled. For each key it keeps the latest settled macros and the
  count. Chains match across branches by place name; independents match by name and place only.
- `MenuIdeas.applyMemory(dishes, memory)` runs on the menu result. A matching dish shows
  **"920 kcal · from your photo last time"** and is ranked on that figure, with the model's forecast
  kept as secondary text. Same rule as `E.ownRefs`: your record outranks the tables.
- The same memory feeds `AiConfirm`'s existing `ownCheck` offer, so a plate you've settled twice is
  offered back on the confirm screen.

### B2. Measure it

- **Analytics:** `MTRACK('photo_update', …)` gains `from: 'menu' | 'other'`, `published`,
  `forecast_kcal`, `range_hit` (whether the settled kcal fell inside `kcal_low..kcal_high`), and
  `eaten` (from A5). That gives us the menu forecast's real-world bias (MPE) and how often its range
  holds, split by published and estimated.
- **Calibration:** `tools/calibrate.mjs` gets a `menu` group. It runs `MENU_IDEAS_PROMPT` on chain
  menu text with known published nutrition (these chain cases exist already for `AI_PROMPT`) and
  reports MAPE, MPE and the published-tag rate. A `settle` group, hand-added like `portion`, takes a
  plate photo, the menu description and a weighed truth. Run both before and after every prompt
  change in this plan.
- **Personal bias, later and only with data:** once someone has 5 or more settled *estimated*
  (non-chain) forecasts, compute the median settled/forecast ratio, capped at ±30%. Show it once on
  the Menu tab: *"Your plates have come in about 12% over the menu forecast."* Apply it to the
  **Fits** ranking only, shown pale in place (Page rule §3). Never apply it to published dishes.

### B3. Better matching for free

`cofidRefHint` and `personalNumbersHint` match on words. Today the settle and refine calls give them
only the dish name and the note. Passing the menu description too adds no calls and no delay.
`priceOne` should get the same hints (it gets neither today).

### B4. Help the photo

- The camera hint for a settle: *"Get the whole plate and your cutlery in. For a bowl, add a second
  shot from the side."* Depth is what one top-down photo can't show, and up to 3 photos already work.
- The describe and settle prompts get the restaurant-plate line from A4 only when there's a place,
  so home meals keep the 27 cm anchor.

### B5. Things deliberately left out

- Keeping the menu photo on the entry. It's too big for the synced blob, and the text context does
  the job.
- A push notification when the food "should" have arrived. That's guesswork about a meal's timing,
  and the diary marker and toast already cover it.
- Volume or depth sensing (LiDAR). Not available in a PWA.

## Tests (all in `npm test`)

`tests/menu-settle.test.js`, new:

- `contextFor` keeps the description, section, price, place and published flag, caps long strings,
  and stores the forecast.
- `settleBrief` includes the menu's wording. For a published dish it names the published figure and
  says it was measured. With no `est_ctx` it equals `priorEstimateBrief`.
- Copy, duplicate and save-as-meal strip `est_ctx`. Settling keeps it and records `settled`.
- `platesMemory` matches the same dish at the same place. It does not match the same name at a
  different independent, and does not match "chicken" against "chicken katsu". The newest settle wins.
- `applyMemory` re-ranks on the settled figure and leaves the others alone.
- Bias: no figure under 5 settles, capped at ±30%, ignores published dishes.
- The settle prompt still contains `UK nutrition estimator` (billing signature).

Extend `tests/menu.test.js` for the one-dish route and `tests/photo-update.test.js` for the branch in
the prompt. Every existing test must still pass.

## Order of work

1. **A1 + A4 + B3.** The context carries over and the settle prompt uses it. No new UI. It's most of
   the accuracy gain and is checked by B2's calibration. Ship and measure.
2. **A3 + A5.** The prompt to take the photo, the Forecast tag, the eaten `Seg`. Canvas first (A6).
3. **A2.** The one-dish route.
4. **B1.** Your plates first.
5. **B2 personal bias.** Only once analytics shows settles are actually happening.

Each step is a PR on its own. `node build.mjs`, commit `index.html` and `sw.js`, then screenshots
with `tools/shot.cjs`.

## Decisions

1. **The first settle of a menu pick is free** (the user, 2026-12-20). The client sends the entry id
   as `settle`. ai-proxy claims one `free_settles` row per entry, caps the month's rows at the free
   allowance, and hands the row back if the call fails. Spend is still recorded.
2. **The tag reads "From the menu".** It says where the number came from, not how sure it is.

## Built

| Plan | Where | Notes |
|---|---|---|
| A1 context on the entry | `MenuIdeas.contextFor`, `addEntry` (`est_ctx`), `Engine.copyableEntry` | Duplicate and Copy to… drop it. Save as meal never carried it |
| A2 one dish | `MenuTab`: **Know what you're having?** → **Price this dish** | Reads the dish off any menu photos attached (images, not PDFs) |
| A3 ask at the right moment | Toast after a pick, the diary row, the Menu tab's first row | The toast closes in seconds, so its message says "Snap it when it comes" and its button is **Snap the plate**, for when the food is already there. The row's camera opens the camera directly |
| A4 settle prompt | `Engine.settlePrompt` / `settleKind` / `settleWords` | Entries without menu context get the old wording, word for word (tested) |
| A5 how much was eaten | The confirm screen's existing fraction chips | **Departure:** no new `Seg`. The chips already ask "How much did you have?". The settle now records the whole plate and the fraction separately (`est_ctx.settled`) |
| B1 your plates first | `Engine.platesMemory` / `plateFor`, `MenuIdeas.applyMemory` | Shown as **Yours** with "The menu says N kcal" |
| B2 measure | `photo_update` gains `from`, `published`, `plate`, `range_hit`, `eaten`, `first`; `tools/calibrate.mjs` gains `menu` and `settle` groups | `settle` cases are hand-added, like `portion` |
| B2 personal bias | Not built | As planned: wait until analytics show settles happening |
| B3 matching | The settle and the one-dish route pass the menu description to the CoFID and own-numbers hints | |
| B4 photo help | Camera hint for menu settles; restaurant-plate line in the prompt | |

`?demo&menu` seeds tonight's dinner as a menu forecast, plus the same dish settled a fortnight ago,
so every new state can be reviewed. The canvas step was skipped: the changes are rows and wording on
existing screens, reviewed on the real build. Screens: `after-diary.png`, `after-diary-dark.png`,
`after-settle-sheet.png`, `after-menu-tab.png`, `after-one-dish.png`.

Tests: `tests/menu-settle.test.js` (engine, menu, billing) and `tests/menu-settle-ui.test.js`
(diary row, Menu tab, save and Undo).

**Server, live 20 December 2026.** Migration `20261220084025_free_settles` is applied (RLS on, no
policies, so only the service role reads or writes it), and ai-proxy is deployed as version 30. The
server went live before the app, so the app never offers a free settle the server would charge for.
