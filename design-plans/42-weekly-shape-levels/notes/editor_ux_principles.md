# Editor UX principles: fixed-total weekly calorie budget across 7 day levels (mobile)

Research note on method: several primary hosts (nngroup.com, baymard.com, blog.iseesystems.com, help.macrofactorapp.com) could not be fetched from this sandbox (DNS blocked). Claims attributed to them below come from search-engine extracts of those pages, not full-text reads, and should be checked against the live page before quoting verbatim. Apple HIG (segmented controls) was read in full.

## 1. Zero-sum / constrained allocation patterns: how good UIs show that raising one slot lowers others

### Takeaway
There are three established patterns: (a) explicit pairwise "move money from X to Y" (YNAB), (b) auto-redistribute across the remaining/unlocked slots with a lock option (MacroFactor, linked sliders), and (c) preview-then-apply a whole reallocation (Copilot Rebalance). Auto-redistribution is known to surprise users and produce allocations they did not intend; the mitigations in the wild are locks, previews, and a persistent visible total.

### Cited Findings
- YNAB: moving money is explicit and pairwise: swipe a category, choose Move Money, pick source and destination; a flip control fixes wrong direction. The user always sees where the money comes from. — [YNAB: Moving Money in Your Plan](https://support.ynab.com/en_us/moving-money-in-your-plan-ryyCKbBJi.md)
- YNAB surfaces constraint violations with a persistent banner ("Cover [#] overspent categories"); tapping lists the problem categories so the user resolves each one. — [YNAB: Handling Overspending](https://support.ynab.com/en_us/overspending-in-ynab-a-guide-ryWoxEyi.md); [YNAB: fewer taps to get back on track](https://ynab.com/whats-new/fewer-taps-to-get-back-on-track)
- Monarch similarly lets users move budget between categories while the monthly total stays the same. — [Monarch help](https://help.monarch.com/hc/en-us/articles/360048883591-Moving-Money-Between-Categories-to-Accommodate-Overspending)
- Copilot Money "Rebalance Budgets": shows a preview of the suggested reallocation before applying it, keeps the total fixed, and asks for scope ("Only this month" vs "From now on"). — [Copilot help: Rebalance budgets](https://help.copilot.money/en/articles/6206302-rebalance-budgets)
- Copilot users have publicly requested the ability to "lock" certain budgets so rebalance does not touch them (fixed costs, sinking funds), showing that whole-set automatic rebalancing without locks frustrates users. — [Copilot feedback: Lock certain budgets from Rebalance](https://feedback.copilot.money/feature-requests/p/lock-certain-budgets-from-rebalance)
- MacroFactor (direct domain precedent): in Coached/Collaborative plans the weekly budget is fixed, so "increases in daily calorie targets one day will decrease calorie targets on other days"; it lets users "shift more calories to training days". — [MacroFactor help: Weekly Budget (search extract)](https://help.macrofactorapp.com/en/articles/92-weekly-budget); [MacroFactor App Store listing](https://apps.apple.com/app/id1553503471)
- MacroFactor editing flow (third-party description, unverified against official docs): tap a day, set target via slider or number entry; the app redistributes the remaining weekly budget across the other *unlocked* days; days can be locked (e.g., for a planned event). — [ntro.it.com guide](https://ntro.it.com/how-to-manually-adjust-calories-macrofactor)
- Linked "chained" sliders that auto-take excess from the remaining sliders "sometimes ended up inadvertently changing the allocations to something the user did not desire" (isee systems, describing why they redesigned their chained slider). — [isee systems: A Better Chained Slider (search extract)](https://blog.iseesystems.com/stella-ithink/a-better-chained-slider/)
- Alternative implementation patterns found in practitioner sources: hard-constrain so values always sum to the total ([Ben Nadel](https://www.bennadel.com/blog/3739-creating-linked-slider-inputs-constrained-to-a-given-total-in-angular-9-0-0-rc-5.htm)); let users overshoot then normalise ([Forio forum](https://forio.com/epicenter/support/t/how-to-make-sliders-connected-and-constrained-to-a-maximum-value/2028)); make one value a computed remainder ([LimeSurvey forum](https://forums.limesurvey.org/forum/can-i-do-this-with-limesurvey/107494-allocate-weighting-across-subquestions-ranking-with-percentage)). These are practitioner/forum sources, not controlled studies.

### Inferences
- For 7 days with named levels, the closest proven precedent is MacroFactor: change one day, others absorb the difference, with locks. The well-documented failure mode (isee, Copilot lock requests) is untouched slots changing unexpectedly, so the editor needs an explicit "where the difference came from" readout (e.g., "+300 kcal Sat; -50 kcal on each of 6 other days") and a way to pin days.
- YNAB's pairwise model is the most transparent but costs more taps; a hybrid is reasonable: default auto-spread across "normal"/unlocked days, with the delta visibly annotated on each affected day after each change (e.g., a small "-50" chip that fades).
- Copilot's preview-then-apply model fits template/preset application (a larger change) better than single-day taps.
- Always keep the fixed weekly total visible and unchanged on screen; it is the anchor that tells users the trade-off is zero-sum.

### Gaps
- No controlled usability study found comparing auto-redistribution vs explicit pairwise transfer vs normalise-on-save for fixed-total allocation.
- Could not read MacroFactor's official help text in full; the lock/redistribute details rely on a third-party guide.
- Monzo pots were not researched in depth (pots are not fixed-total, so likely a weak analogue).

## 2. Discrete named levels vs continuous sliders vs steppers vs segmented controls on mobile

### Takeaway
Evidence and platform guidance favour discrete, labelled choices for a small ordered set: sliders are poor for precise values on touch, while segmented controls are recommended for up to about 5 options on iPhone. A 5-level scale fits exactly at Apple's iPhone segment limit; 7 days x 5 levels suggests one compact control per day (or a per-day picker sheet) rather than 7 free sliders.

### Cited Findings
- NN/g: sliders suit cases where "the precise value won't matter to the user, but rather only the approximate range"; "the level of control needed to meticulously operate a slider to an exact value is simply not realistic on touch interfaces"; older users with less steady hands may struggle. NN/g praises showing the live value above the thumb (Airbnb). — [NN/g: Slider Design (search extract)](https://nngroup.com/articles/gui-slider-controls/)
- Baymard: sliders can work but "must adhere to a handful of implementation details to avoid causing more harm than good." — [Baymard: Slider interfaces (search extract)](https://baymard.com/research-articles/slider-interfaces)
- "For precise input, a slider can never beat a regular input field." — [Smashing Magazine: Designing the Perfect Slider](https://smashingmagazine.com/2017/07/designing-perfect-slider); Adobe Spectrum recommends pairing a slider with an input field for precise values — [Adobe Spectrum: Slider](https://spectrum.adobe.com/page/slider)
- Touch is far less precise than mouse; "fat finger" problems make it hard to hit the intended thumb. — [USPTO patent 10001909, Touch optimizations for range slider controls](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10001909)
- Apple HIG segmented controls: "Aim for no more than about five to seven segments in a wide interface and no more than about five segments on iPhone"; keep segment widths equal; prefer either text or images, not both; use nouns for labels; a segmented control shows selection state clearly and preserves grouping. — [Apple HIG: Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls.md)
- Apple HIG steppers: for incremental values; sit next to a field showing the value; work well alone for small changes, pair with a text field for large changes. — [Apple HIG: Steppers](https://developer.apple.com/design/human-interface-guidelines/steppers.md)
- Material (M2 spec): discrete sliders snap to evenly spaced tick marks; "each tick mark should change the setting in increments that are discernible to the user"; discrete sliders are set by reading the value indicator. — [Material Design 2: Sliders](https://m2.material.io/components/sliders); Angular Material notes the spec recommends tick marks + thumb label for discrete values like a 1–5 rating — [Angular Material slider](https://material.angular.io/components/slider)
- Touch target sizes: Apple HIG 44pt; Material 48dp; WCAG 2.2 SC 2.5.8 (AA) minimum 24x24 CSS px (or spacing exception); WCAG 2.5.5 (AAA) 44x44 CSS px. — [W3C Understanding Target Size (2.5.5)](https://www.w3.org/WAI/WCAG21/Understanding/target-size.html); [Deque axe target-size rule](https://dequeuniversity.com/rules/axe/4.8/target-size); [Google Android accessibility: Touch target size](https://support.google.com/accessibility/android/answer/7101858?hl=en-GB)

### Inferences
- Width budget at 390px: 5 equal segments in ~358px usable width (16px margins) gives ~71px per segment, comfortably above 44px. But 7 days x 5 segments as a grid gives ~51px columns for days; a 7-column bar chart with 5 vertical tap stops per column is feasible only if each stop is >=44px tall (5 x 44 = 220px), which fits on a phone.
- Discrete named levels (very low / low / normal / a bit high / very high) match the user's actual decision (relative intent, not exact kcal) and avoid slider precision problems; show the resulting kcal as secondary text so precision is still visible.
- Steppers (+/- per day moving one level) are a good accessible fallback and keyboard/screen-reader-friendly alternative to drag; they need the current level displayed adjacent.
- A continuous slider per day would invite unnecessary precision, compound with auto-rebalancing (every drag frame re-spreads other days), and amplify the "things moved that I didn't touch" problem.
- Fitts's law (general HCI knowledge, not sourced in this session): bigger, closer targets are faster to hit; argues for large per-level tap zones rather than small slider thumbs.

### Gaps
- No study found specifically benchmarking 5-level segmented control vs slider for setting relative intensity on mobile.
- Could not access the current Material 3 slider text (m3.material.io) for discrete-slider guidance; M2 cited instead.
- No sourced citation for Fitts's law / Hick's law obtained (lawsofux.com not fetched).

## 3. Direct-manipulation bar charts (dragging bar heights) on touch

### Takeaway
Dragging bar heights is an established, intuitive interaction in visualization research, but evidence for precise value entry on touch is thin, and WCAG 2.2 requires a non-drag single-pointer alternative. Use the bar chart as the visual/overview layer and support tap-to-set (tap a level band) plus steppers rather than relying on drag.

### Cited Findings
- Qualitative study (10 participants, 15 operations each on scatterplot, bar chart, histogram): dragging a bar's height is a natural strategy people use to adjust data values; also used for sorting/merging. — [Saket et al., Investigating Direct Manipulation of Graphical Encodings, arXiv 1908.00679](https://arxiv.org/pdf/1908.00679)
- DimpVis (dragging bars/points to navigate time-varying data): bar chart and scatterplot versions were subjectively preferred overall and competitive with a time slider, but the bar chart version was less preferred than scatterplot. — [Kondo & Collins, DimpVis, IEEE TVCG 2014](https://vis.cs.ucdavis.edu/vis2014papers/TVCG/papers/2003_20tvcg12-kondo-2346250.pdf)
- Touch-based visualization interaction has been studied vs WIMP-style controls ported to touch (Drucken et al., CHI 2013). — [Microsoft Research TouchViz CHI 2013](https://microsoft.com/en-us/research/wp-content/uploads/2016/02/touchvis-CHI2013-cameraready.pdf)
- WCAG 2.2 SC 2.5.7 Dragging Movements (AA): any function operated by dragging must have a single-pointer alternative (e.g., tapping a point on a track to move the thumb there; typed input), unless dragging is essential. Swipe-only alternatives don't count. — [W3C Understanding 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements); [W3C failure F108](https://www.w3.org/WAI/WCAG22/Techniques/failures/F108.html)

### Inferences
- A 7-bar chart where each bar's column is divided into 5 tappable level bands (tap = set level) gives direct manipulation feel, satisfies 2.5.7, and avoids precision issues. Drag can be layered on as a snap-to-level enhancement.
- Drag conflicts with page scroll on mobile web (vertical drag on a bar vs vertical scroll) — a known practical pitfall; tap-to-set avoids it. (Inference from general mobile web behaviour; not sourced.)
- If dragging one bar auto-adjusts the other six in real time, other bars moving under the user's finger is likely disorienting; prefer committing the change on release/tap and then animating the others.

### Gaps
- No study found that directly measures accuracy/time of touch bar-dragging vs steppers/segmented controls for value entry.

## 4. Presets/templates + customisation, defaults, progressive disclosure, recognition over recall

### Takeaway
Users overwhelmingly keep defaults, so the starting template determines most users' plans. Offer a small set of named, previewable presets (e.g., "Even", "Weekend higher", "Training days higher") and let users tweak individual days from there; preview-before-apply (Copilot) works well for whole-week changes.

### Cited Findings
- NN/g: "assume that users will not change defaults and plan for this in your designs"; people tend to stick with defaults. — [NN/g: The Danger of Defaults (video page)](https://www.nngroup.com/videos/the-danger-of-defaults/)
- Secondary sources attribute to Jared Spool a finding that fewer than 5% of users change default settings (original not verified). — [Coding Horror: The Power of Defaults](https://blog.codinghorror.com/the-power-of-defaults/)
- Academic: evidence that users rarely change defaults in consumer software. — [Influencing Software Usage, arXiv cs/9809018](https://arxiv.org/pdf/cs/9809018)
- Copilot's rebalance previews the whole reallocation before commit and lets the user choose scope. — [Copilot help](https://help.copilot.money/en/articles/6206302-rebalance-budgets)
- MacroFactor markets "shift more calories to training days" as a named intent, i.e., the user expresses the goal and the system computes numbers. — [MacroFactor App Store listing](https://apps.apple.com/app/id1553503471)

### Inferences
- Default should be the safest, most common choice (all days "normal" or the app's recommended pattern), so non-engaging users get a sensible plan.
- Presets should be shown as mini 7-bar thumbnails (recognition over recall) rather than text-only names.
- Progressive disclosure: show levels/labels first; reveal exact kcal per day, locks, and floors on expansion or in a detail sheet.
- After a user edits a preset, label the state "Custom (based on Weekend higher)" so they can return to the template.

### Gaps
- No primary NN/g article text on defaults/progressive disclosure was fetched (site blocked); only the video page extract.
- No published research found on preset-thumbnail effectiveness for allocation editors specifically.

## 5. Error prevention and constraint communication: floors, capping, rebalancing, undo vs confirm

### Takeaway
Prefer preventing impossible states (disable/annotate levels that would breach a floor) and offering undo over confirmation dialogs for frequent, reversible edits. When a request is capped or rebalanced, say so specifically, in place, at the moment it happens; never use colour alone to flag it.

### Cited Findings
- NN/g: don't overuse confirmation dialogs; be specific about what users are agreeing to; NN/g notes an even better design for a destructive example would allow undo. — [NN/g: Confirmation Dialogs](https://www.nngroup.com/articles/confirmation-dialog/)
- Practitioner consensus: undo suits reversible actions; confirmation suits rare, irreversible ones; undo toasts can be missed for infrequent actions. — [Andy Matuschak: Prefer undo to confirmation steps](https://notes.andymatuschak.org/zXH4ASvHNz488hCNgrBjQJK); [UX Design: microcopy for confirmation dialogues](https://uxdesign.cc/are-you-sure-you-want-to-do-this-microcopy-for-confirmation-dialogues-1d94a0f73ac6); [W3C COGA list summarising Smashing "Confirm or Undo"](https://lists.w3.org/Archives/Public/public-cognitive-a11y-tf/2020Apr/0059.html)
- Norman's design principles for automated systems include: assume errors will occur, provide continual feedback, plan for the worst. — [Norman, The "Problem" of Automation (NASA NTRS)](https://ntrs.nasa.gov/api/citations/19900004678/downloads/19900004678.pdf)
- YNAB keeps a persistent, actionable alert for constraint violations rather than a blocking modal. — [YNAB: Handling Overspending](https://support.ynab.com/en_us/overspending-in-ynab-a-guide-ryWoxEyi.md)
- MacroFactor advises users to stay "relatively close to your calorie targets most days" rather than chasing perfection, i.e., it treats targets as guidance. — [MacroFactor help: adjusting for overages](https://help.macrofactorapp.com/en/articles/108-how-to-adjust-calorie-targets-to-account-for-overages-or-to-roll-over-unused-calories)

### Inferences
- Floors: if setting Saturday to "very high" would push other days below a safe minimum, either (a) disable that level with an inline reason ("Other days would drop below 1,400 kcal"), or (b) apply the maximum achievable and show "Capped at +450 kcal — other days are at their minimum". Option (a) prevents error; (b) needs clear in-place messaging.
- Per-edit level changes are frequent and reversible: use an undo affordance (toast with "Undo" or a persistent undo button), not a confirm dialog. Reserve confirmation for "Reset week"/"Apply preset over custom edits", or use preview-then-apply.
- A "Save"/"Done" step with a summary diff (which days changed and by how much) gives a natural checkpoint without per-tap confirms.

### Gaps
- No empirical data found on capped-request messaging specifically.
- Exact safe-floor values are a nutrition question outside this note's scope.

## 6. Accessible level encoding: colour plus shape/label, colour-blind safety

### Takeaway
WCAG 1.4.1 (Level A) forbids colour as the sole carrier of meaning; each level needs a redundant visual cue (text label, bar height, icon/pattern) and a programmatic name for screen readers. For an ordered 5-level scale, bar height + short text label already provide redundancy; colour can be a supporting ordered (sequential/diverging) ramp.

### Cited Findings
- WCAG 1.4.1: "Color is not used as the only visual means of conveying information... Use information in addition to color, such as shape or text"; colour is fine when redundant with another indicator; failure example: indicating state with colour only. Programmatic access to colour-coded meaning falls under Guideline 1.3. — [W3C Understanding SC 1.4.1](https://www.w3.org/WAI/WCAG21/Understanding/Use-of-Color.html); [MDN: Use of color](https://developer.mozilla.org/docs/Web/Accessibility/Understanding_WCAG/Perceivable/Use_of_color)
- Non-text contrast (WCAG 1.4.11) applies to UI component and graphical object boundaries (e.g., bars, selected segment states). — [W3C Understanding Non-text Contrast](https://w3.org/WAI/WCAG22/Understanding/non-text-contrast)
- Apple HIG: segmented controls should use either text or images, not mixed, with noun labels. — [Apple HIG: Segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls.md)

### Inferences
- Levels "very low ... very high" are ordinal around "normal", so a diverging encoding (cool below normal, neutral at normal, warm above) is semantically apt, but the red/green axis must be avoided; blue/orange diverging ramps are commonly used for colour-blind safety (general knowledge; not sourced here).
- Redundant cues: bar height (primary), short label or abbreviation (e.g., "−−", "−", "=", "+", "++" or "V.low"), and accessible name like "Saturday: a bit high, 2,350 kcal".
- Selected state in a segmented control must be distinguishable by more than hue (fill vs outline, weight, check mark).

### Gaps
- No specific colour-blind-safe palette was sourced in this session (e.g., Okabe-Ito, ColorBrewer); recommendations here are general knowledge.

## 7. Explaining "a normal day changed although I didn't touch it" (automation transparency)

### Takeaway
Research on automation says the problem is not automation itself but inadequate feedback: users get "automation surprises" when a system changes things without showing what it did and why. The fix is continual, specific feedback at the point of change, previews before large automatic changes, and user control (locks/undo) over what the automation may touch.

### Cited Findings
- Norman: automation's problems stem from "inappropriate feedback and interaction, not over-automation"; systems work under normal conditions but give operators too little feedback; principles: provide continual feedback, assume errors. — [Norman 1990, NASA NTRS](https://ntrs.nasa.gov/api/citations/19900004678/downloads/19900004678.pdf); [jnd.org essay page](https://jnd.org/problem-of-automation-inappropriate-feedback-and-interaction-not-over-automation/)
- Woods/Sarter "automation surprises": operators are surprised by what automation does or fails to do; risk is greatest with weak feedback about the automation's activities and future behaviour. Mode awareness = understanding of the system's current and future behaviour. — [Sarter, Woods & Billings, Automation Surprises (NASA NTRS)](https://ntrs.nasa.gov/api/citations/19980016965/downloads/19980016965.pdf); [Taylor & Francis: Automation surprise](https://taylorandfrancis.com/knowledge/Engineering_and_technology/Systems_%26_control_engineering/Automation_surprise)
- Chained sliders that auto-redistribute have been observed to inadvertently produce allocations users did not want. — [isee systems (search extract)](https://blog.iseesystems.com/stella-ithink/a-better-chained-slider/)
- Users explicitly ask for locks to exempt items from automatic rebalancing. — [Copilot feedback board](https://feedback.copilot.money/feature-requests/p/lock-certain-budgets-from-rebalance); MacroFactor reportedly offers per-day locks — [ntro.it.com guide](https://ntro.it.com/how-to-manually-adjust-calories-macrofactor)

### Inferences
- Concrete patterns derived from the above:
  - Inline delta chips on auto-adjusted days after each edit ("−60 to balance Sat").
  - A one-line summary under the chart: "Saturday +360 kcal, taken evenly from 6 normal days. Weekly total unchanged: 14,000 kcal."
  - Distinguish user-set levels from auto-adjusted values visually (e.g., user-set = solid label; auto = "auto" tag or dotted outline), so mode awareness is maintained.
  - Explain the rule once in plain words (empty state / first edit coach mark): "Your weekly total stays the same. Raising a day lowers your other days a little."
  - Animate affected bars briefly after release so the change is noticed, not hidden; respect reduced-motion preferences.
  - Lock/pin per day, plus undo.
- Keeping the levels discrete and the auto-adjustment in kcal only (the *level label* of untouched days stays "normal" while its kcal shifts slightly) may reduce confusion; but if "normal" kcal visibly drifts, label it "normal (adjusted)" or show the normal baseline vs actual.

### Gaps
- No HCI study found specifically on explaining side-effects of auto-balancing in consumer budget/allocation UIs; guidance is extrapolated from aviation automation research and practitioner patterns.
