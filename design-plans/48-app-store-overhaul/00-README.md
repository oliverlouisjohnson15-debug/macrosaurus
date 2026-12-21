# 48 · App Store overhaul: the dino is the hub

Status: PROPOSED 2026-12-21. Nothing is built yet. Each phase below is one PR, built with the
`build-page` skill. A phase marked **canvas** starts on a `/design` board before any code.

Screens: `before-*.png` (390 px, `?demo`, paper theme, taken on `12b84dd`).

## The ask

> I'm about to try to get into the App Store, so I want a final UI overhaul to make it as clean and
> sleek as possible. Keep the core tenets of Macrosaurus, but make it feel like a more modern,
> AI-first nutrition app. Strip back the fight element: it's overkill. The dino should be front and
> centre, the hub of the app.

## What stays (the core tenets)

- **The engine decides the numbers. The AI explains them and does the typing.** Targets, check-ins
  and the weekly shape stay deterministic and evidence-backed. The AI never sets a target.
- **One dino, one voice.** The buddy is how the app talks to you. It cheers and never scolds, and
  it stays neutral about food.
- **Retro in the details, not everywhere.** Notched windows, HP meters, the ▶ cursor, Silkscreen
  for tracked numbers, the sprites. Calm paper underneath.
- **The Page rules** in `DESIGN.md`: one hero per screen, priced choices, undo instead of confirm,
  and what the app did on its own shown pale next to what you set.

## What's wrong today (from the screenshots)

1. **The dino is a side character.** On Today it sits *under* the numbers in a strip, and the place
   you get to know it (Play) is a sheet off the top bar. Talk, the most AI-first thing in the app,
   is three taps deep: bar dino → Play → Talk to Chompers.
2. **The fight is a second game.** Play has Battle (weekly boss, daily hunt, attack/defence/health,
   amber prizes) and Shop (amber prices). It adds a currency, stats and rules to learn. It's about
   1,000 lines of UI (`FightModal`, `ShopView`, `ArenaSwatch`, the boss tables), plus `fight` and
   `amber_ledger` in the store.
3. **Logging is search-first.** The + opens a meal sheet with a search field. Photo, voice, "Estimate"
   and eating out are all there, but as small extras around the search box. An AI-first app leads
   with "tell me what you ate".
4. **Everything is boxed equally.** Every section on every tab gets the same 2–3px ink frame, so
   the hero doesn't stand out and the pages feel heavy and dated. That's the biggest single reason it
   reads "old" rather than "retro".
5. **The top bar does three jobs.** Context title, a gold Premium chip and the gear. The chip is a
   second gold next to the page's gold button, and reviewers and users read a permanent upsell
   in the chrome as nagging.

## The direction

**Home is the dino's place.** The first tab becomes *Home*, with the valley scene as the hero:
the dino big, standing in it, its mood and stage readable at a glance. Today's numbers live *in*
that hero (kcal left as the pixel figure, four macro HP meters under the scene), not in a separate
box above it. Under the hero sits the one dialogue box: the dino's single most useful line for
right now (an insight, the check-in, a nudge), with at most two answers.

**Talking to the dino is how you use the app.** The raised + in the tab bar becomes the dino's
composer. It opens with one field ("Tell Chompers what you ate…") and three buttons in it: camera,
mic, barcode. Typed or spoken text goes to the parser that already exists; a photo goes to photo
logging. Search moves *under* the field as "Or search foods", with recents. What the AI filled in is
shown pale with its source ("estimated from photo") until you accept it, using Page rule 3. The same
composer answers questions ("how much protein is left?"), which replaces the separate Talk screen.

**Growth instead of fighting.** The dino grows with consistency: stages, bond, outfits and scenes.
These unlock from milestones you already reach (logging streaks, check-ins, training weeks, PRs), not
from a currency. Battle, bosses, daily hunts, attack/defence stats, amber and the shop's prices go.
Tapping the dino on Home opens its profile: name, stage and next stage, bond, outfits, milestones.
That replaces the Play sheet.

**Lighter, more modern shell.** Same palette, same type, fewer frames:

- **One heavy frame per screen.** The hero keeps its 3px notched window, and the dialogue box keeps its
  window. Start-menu sections drop to a 1px hairline window (or none, on Food's diary) with more air
  between them.
- **Large titles on tab roots.** A 28/700 Plex page title on the paper, collapsing into the 17px bar
  title on scroll (the iOS pattern), instead of the title living only in the purple bar.
- **Calmer bar.** The purple bar slims down and holds the dino lane and the gear only. Premium leaves
  the bar for You, plus the paywall moments that already exist (AI allowance, insights).
- **Spacing on an 8px grid.** 20px page gutters, 24px between sections, and 56px rows kept.
- **Motion that feels native.** Sheets spring up in 250ms, numbers count to their new value when you
  log, and the dino reacts (cheer, nod) to what you just did. All of it stops under reduced motion.

## Phases

Each phase is one PR. Order matters: phase 1 changes the parts every later page uses.

| # | Phase | How | What changes |
|---|---|---|---|
| 1 | **Foundations** | **canvas** (a system board) | `DESIGN.md` updated first: frame weights, large titles, spacing, the bar, the composer button. Then `styles.css` and the primitives (`AppBar`, `TabBar`, `Section`, `Hero`, `Sheet`). Every page shifts at once, with no page logic changed |
| 2 | **Strip the fight** | build, no canvas | Remove Battle, Shop prices, amber UI, bosses and daily hunt. Keep owned cosmetics. Map milestones to unlocks. **Back-compat:** `fight` and `amber_ledger` stay readable in `store.js` (never deleted, just no longer written or shown), so old saves and merges still work. Tests that pin fight behaviour are removed, with the reason given |
| 3 | **Home: the dino hub** | **canvas** | Today → Home. Valley hero with numbers in it, one dialogue box, at most three rows (training, weight, check-in). Tap the dino → profile sheet (replaces Play). The bar dino only walks when the hero scene is scrolled away (the rule from plan 37) |
| 4 | **The composer (AI-first logging)** | **canvas** | The + becomes "Tell Chompers". Text, voice, photo and barcode in one field, search under it. A parsed result is shown as editable lines with the source on each, then one Add. Questions get answered in place. Talk folds into it |
| 5 | **Food** | `improve-ui` audit, then build | Diary on the lighter frames, the macro summary as one compact HP strip, and meal headers without boxes. Cook keeps its own Seg |
| 6 | **Progress and Train** | `improve-ui` audit, then build | Mostly inherited from phase 1 (both were redone recently, in plans 44 and 45). Fix what the new weights expose. The session screen gets the same shell |
| 7 | **You, paywall, onboarding** | audit; onboarding hatch on **canvas** | Settings on the new rows. Premium as a calm row, with the paywall in its existing moments. Onboarding ends by hatching the dino *on Home*, so the hub is the first thing you see |
| 8 | **Ship check** | checklist | Every state in Page rule 7, both themes, at 375 px and 390 px, 44 px targets, contrast measured, plus App Store screenshots (Home, composer, photo log, Progress, Train) |

## App Store items that shape the UI

These aren't design choices, but they decide what some screens must hold. Check each against the
current guidelines before submitting.

- **Payments.** The web app takes Premium through Stripe (`openPortal`). Inside an iOS app, digital
  subscriptions have to go through Apple's in-app purchase (guideline 3.1.1). The paywall in phase 7
  should be built so the purchase button can be swapped per platform.
- **A native wrapper.** There's no Capacitor or similar in the repo yet. A bare PWA wrapper risks
  rejection for minimum functionality (4.2). Native camera, haptics, HealthKit steps and sleep, and
  notifications are what usually clear it, and phases 3 and 4 are where those show.
- **Account deletion** is already in You (5.1.1(v)). Keep it reachable after phase 7.
- **Health and AI claims.** Keep the Page rules' "never claim more than the evidence says". Label AI
  estimates as estimates (the composer's pale-until-accepted lines do this).
- **Privacy labels.** PostHog and Sentry load at start-up, so they have to be declared.

## Open decisions

1. **Drop amber entirely?** Recommended: yes. Outfits unlock by milestone, and anything already
   bought stays owned. The alternative keeps amber, earned by logging, as a light shop, but that's
   still a currency to explain.
2. **Rename Today to Home?** Recommended: yes, so the tab is named for the place, not the date.
3. **Large titles and a slimmer purple bar** (phase 1)? This is the biggest visual change, and the
   canvas will show it against the current shell before anything is built.
4. **Premium out of the top bar?** Recommended: yes, for review and for calm. It's a growth decision
   (`BarPremium` has history), so it's yours to make.
