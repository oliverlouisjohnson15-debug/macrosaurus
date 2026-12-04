# Competitor patterns for calorie cycling, high/low days, refeeds and per-day macro targets (as of Dec 2026)

> Method note: page fetching (WebFetch) was blocked in this session for help.macrofactorapp.com, help.joincarbon.com and avatarnutrition.freshdesk.com, because those hosts are not on the session's network allowlist. Everything below comes from search-result summaries of those pages, not from reading them in full. Exact UI labels and numbers are therefore thinner than intended. Where a claim rests only on a search snippet, it is flagged. No Reddit threads came back in search results, so the user-sentiment evidence is mostly from vendor forums (Cronometer, MyFitnessPal, Trainerize ideas board).

## Q1. MacroFactor: calorie shifting, the coached vs collaborative split, per-day editing

### Takeaway
MacroFactor offers two levels of control. Coached programs have a binary "Distribute evenly" vs "Shift calories" choice: the user picks the high days, and the shifts are deliberately modest and preset. Collaborative programs give freeform per-day editing with day locking, inside an algorithm-set weekly budget. There is no named multi-level choice (e.g. "slightly high" vs "very high") in coached mode, and I found no documented weekday template.

### Cited Findings
- Coached program setup asks for an even or uneven weekly distribution. "Distribute evenly" gives the same calorie and macro targets every day. "Shift calories" moves extra calories to specific days while staying within the weekly calorie budget. — [MacroFactor Help: Program options in Coached mode](https://help.macrofactorapp.com/en/articles/34-what-are-the-different-program-options-in-coached-mode) (via search snippet; the article is about 3.5 years old per search metadata, so flag as possibly dated)
- Per the same article, "by default, the calorie shifts on 'coached' plans are quite modest." Users who want more aggressive shifting are pointed to a "collaborative" plan. The article's examples are adding calories on training days or on a regular social-event day. — [MacroFactor Help](https://help.macrofactorapp.com/en/articles/34-what-are-the-different-program-options-in-coached-mode)
- Coached setup also asks about a calorie floor: the standard floor is 1200 kcal/day, which "might be too high" for people with low energy expenditure, implying the floor is adjustable. — [MacroFactor Help](https://help.macrofactorapp.com/en/articles/34-what-are-the-different-program-options-in-coached-mode)
- A 2026 third-party review describes the two options as "Shift Calories (high/low days)" vs "Distribute Evenly". It says the shift suits a higher-calorie day on workout days and lower intake on rest days. — [FeastGood MacroFactor Review 2026](https://feastgood.com/macrofactor-review/)
- MacroFactor has no dedicated refeed, diet break or carb-cycling mode, by design. For refeeds it suggests picking 1–3 days a week to raise calories and carbs, or using the "shift calories" option during coached setup, which "is perfectly suited to enable just about any refeed strategy". Examples given are Mon/Wed/Fri and Fri/Sat. — [MacroFactor Help: Refeeds, diet breaks, carb cycling](https://help.macrofactorapp.com/en/articles/30-does-macrofactor-support-refeeds-diet-breaks-or-carb-cycling)
- On Collaborative programs, the algorithm still updates the weekly calorie target, but "you have considerably more control over your daily calorie and macronutrient targets". — [MacroFactor Help: Adjust targets for overages / roll over](https://help.macrofactorapp.com/en/articles/108-how-to-adjust-calorie-targets-to-account-for-overages-or-to-roll-over-unused-calories)
- The Collaborative editing flow: adjust one day's calorie target, for example to match what was actually eaten, and "lock" the days you don't want affected. The remaining unlocked days absorb the difference, which keeps the week zero-sum. Tapping a day shows that day's targets; deselecting the column shows the week summary. — [MacroFactor Help article 108](https://help.macrofactorapp.com/en/articles/108-how-to-adjust-calorie-targets-to-account-for-overages-or-to-roll-over-unused-calories) (via search snippet)
- The MacroFactor app page says it allows custom macro targets day to day. — [macrofactor.com/macrofactor](https://macrofactor.com/macrofactor/)

### Inferences
- MacroFactor's model is two-tier. The coached tier is opinionated and preset, with the user choosing which days and the app choosing the size. The collaborative tier is freeform per-day numbers plus locks, with redistribution across unlocked days. Different sizes of high day are possible only in the collaborative tier, by typing different numbers.
- The weekly budget is the invariant in both tiers. The lock-and-redistribute pattern is the main zero-sum mechanic, which Carbon shares (see Q2).

### Gaps
- Exact coached shift magnitude (kcal or % per high day), how low days are computed, and the precise control type on the mobile editor (stepper, slider or text field). These are not available without the help pages or app screenshots.
- Whether 2025–2026 MacroFactor releases changed the shift options, e.g. adding a shift-size choice. No changelog evidence found.
- r/MacroFactor user feedback on calorie shifting: no Reddit threads were returned by search.

## Q2. Other apps: per-day targets, high/low/refeed days, how levels are chosen

### Takeaway
Most trackers implement per-day targets as either (a) per-weekday goal overrides or named templates assigned to weekdays (MyFitnessPal, Cronometer, Carb Manager, Eat This Much), which are not zero-sum, or (b) a weekly-budget planner that redistributes when one day changes (Carbon, Lose It, Avatar, MacroFactor), which is zero-sum. None of the sources found offers a built-in multi-level ladder such as "a bit high" vs "very high". Multiple levels only arise through freeform numbers or multiple user-made templates.

### Cited Findings
**Carbon Diet Coach**
- The Calorie Planner works in 7-day increments. Users move calories between days, and carbs and fat stay in a fixed ratio when calories change. — [Carbon blog: Weekly calorie budgeting](https://www.joincarbon.com/blog/weekly-calorie-budgeting-weekends-eating-out); [Carbon Help: Calorie planner](https://help.joincarbon.com/en/articles/6004818-calorie-planner)
- Any day, including past days, can be locked. Raising one day's calories spreads the difference evenly across the other unlocked days. — [Carbon Help: How to plan a fasting day](https://help.joincarbon.com/en/articles/17190481-how-to-plan-a-fasting-day-in-carbon); [Carbon blog](https://www.joincarbon.com/blog/weekly-calorie-budgeting-weekends-eating-out)
- A fasting day can be set to 0, and its calories go to the other unlocked days. This requires at least one other unlocked day. — [Carbon Help: fasting day](https://help.joincarbon.com/en/articles/17190481-how-to-plan-a-fasting-day-in-carbon)
- Floor: the planner will not push targets below a lean-body-mass-based floor. If targets are already at the floor, it won't move calories down, and Carbon recommends eating the same targets daily. — [Carbon Help: Why won't the calorie planner adjust](https://help.joincarbon.com/en/articles/6059935-why-won-t-the-calorie-planner-adjust)
- Carbon says it does not offer carb cycling as such and points users to the Calorie Planner. The planner start day can match the check-in day and can reset after each check-in. — [Carbon Help: How do I carb cycle](https://help.joincarbon.com/en/articles/6044411-how-do-i-carb-cycle)
- Shifting can push daily intake outside standard targets, which affects the compliance score. — [Carbon Help: Compliance](https://help.joincarbon.com/en/articles/6004813-why-compliance-is-the-foundation-of-your-progress-in-carbon)
- Carbon shipped a "Planner 2.0" release. — [Carbon blog: Introducing Planner 2.0](https://www.joincarbon.com/blog/release-78) (details not retrieved)

**Avatar Nutrition**
- High/Low Days "borrow" carbs and fats from low days to fund high days and keep the weekly intake on target. High days get more carbs and fat. — [Avatar blog: Carb cycling & high/low days](https://www.avatarnutrition.com/blog/nutrition-info/carb-cycling-and-high-low-days); [Avatar: Reverse dieting guide](https://medium.com/avatar-nutrition/the-complete-guide-to-reverse-dieting-31ca58a8b54d)
- The number of high days is flexible: "if you need four high days each week… or you'd like to experiment with adding just one — it all works". The requirement is that the weekly average stays in a deficit. — [Avatar blog](https://www.avatarnutrition.com/blog/nutrition-info/carb-cycling-and-high-low-days)
- Compliance is judged on weekly averages: within 10 g protein and carbs and within 5 g fat. — [Avatar check-ins](https://www.avatarnutrition.com/how-it-works/check-ins) (via search snippet)
- A support article explains how to change High/Low days, and a carb:fat slider sits in Diet Settings. — [Avatar support](https://avatarnutrition.freshdesk.com/support/solutions/articles/19000084811-how-do-i-change-high-low-days-) (not fetched; snippet only)

**Lose It! (Premium)**
- "Calorie Scheduling" lets users schedule higher days and lower days "so that your plan fits in your lifestyle", e.g. eating more on weekends. — [Lose It! App Store listing](https://apps.apple.com/us/app/lose-it-calorie-counter/id297368629?uo=4)
- Reported flow: Profile > Program > Calorie Schedule > Add Calorie Schedule. The user picks the high days and the number of extra calories, and the app automatically lowers the remaining days to keep the weekly goal. — [ntro.it.com guide](https://ntro.it.com/how-to-change-calories-on-the-lose-it-app-for-custom-control) (unofficial source; verify)

**MyFitnessPal Premium / Premium+**
- Lets users set custom calorie and macro goals for any day of the week, in grams or percentages. Support lists "custom goals – set different calorie and macro goals by day". — [MFP Support: Premium features](https://support.myfitnesspal.com/hc/en-us/articles/360032625951-what-are-the-features-of-myfitnesspal-premium); [MFP Support: Premium](https://support.myfitnesspal.com/hc/en-us/articles/34347930588557-Premium)
- Flow per older guides: Goals > Calorie & Macronutrient Goals > Add Daily Goal, select the day(s), and enter values. — [Working Against Gravity tutorial](https://www.workingagainstgravity.com/myfitnesspal-premium-tutorial-set-different-macros-for-different-days) (older; menus may have changed)
- Users have asked for goals tied to training days rather than fixed weekdays. — [MFP community: Macros for training and rest day](https://community.myfitnesspal.com/en/discussion/10900866/macros-goal-setting-for-training-and-rest-day)

**Cronometer (Gold)**
- The Macro Scheduler (More > Targets > Macro Scheduler) lets users build templates from Macro Ratios, Fixed Targets or the Keto Calculator, then assign a template to each weekday. A one-off edit in the diary affects only that day. — [Cronometer blog: Macro Scheduler](https://cronometer.com/blog/target-scheduler); [Cronometer support](https://support.cronometer.com/hc/en-us/articles/4406120372244)
- It is day-of-week only, with no alternating weeks. — [Cronometer forum: Target scheduling by week](https://forums.cronometer.com/discussion/comment/17350/)

**Carb Manager (Premium)**
- The user sets goals, then goes to the "Carb & Macros Cycling" section, picks "Specific Days" and applies the goals to the chosen weekdays. Other days keep the main goals. It can cycle calories, fiber, sugars and more, and is unavailable if Smart Macros or Ease Into My Diet is on. "Show Advanced" lets goals apply to past days. — [Carb Manager docs](https://carbmanager.document360.io/docs/repeat-goals-on-specific-days-with-carb-and-macro-cycling) (2022–2023 docs)

**Eat This Much**
- Users create multiple named "nutrition target profiles", e.g. "Workout day" with higher calories and protein and "Rest day" with lower calories, and assign a profile per weekday in the weekly planner. — [Eat This Much tutorial #2](https://blog.eatthismuch.com/eat-this-much-tutorial-2-editing-and-creating-your-nutrition-target-profiles/); [Eat This Much how-to](https://www.eatthismuch.com/how-to/)

**FoodNoms**
- A 20 Nov 2025 update allows tweaking a single day's goal without affecting later days. Examples given are carb cycling (+200 g carbs every 4 days), heavy-lifting days, weekends and cheat days. — [FoodNoms news](https://foodnoms.com/news/carb-cycling-cheat-days-and-usability-improvements)

**RP Diet**
- RP's templates use named day types: non-weight-training, light, moderate and hard training days, differentiated mainly by carbs. — [Scribd: How to use RP Diet templates](https://www.scribd.com/document/409736249/MFL-08) (secondary and old source; the current app was not verified)

**Trainerize**
- A long-running ideas-board request asks for "different daily macro goals for different days or workout / non-workout days for carb cycling", which suggests it was not native at the time of the request. — [ABC Trainerize ideas board](https://ideas.abcfitness.com/forums/167887-coach-trainer-abc-trainerize/suggestions/35059897-have-different-daily-macro-goals-for-different-day)

### Inferences
- There are three level-selection patterns: (1) choose which days are high and let the app pick or redistribute (MacroFactor coached, Lose It, Avatar); (2) freeform per-day kcal with lock and redistribute (MacroFactor collaborative, Carbon); (3) named templates or profiles assigned to weekdays (Cronometer, Eat This Much, RP day types, MFP, Carb Manager). Pattern 3 is the only one that naturally supports several distinct levels (RP's light/moderate/hard is the clearest multi-level ladder), but it is not zero-sum.
- No source found combines named multi-level days with automatic weekly zero-sum balancing. That looks like a gap in the market.

### Gaps
- No reliable 2025–2026 information found for Noom, Alpha Progression nutrition, Macros First, Mealvana or Stronger by Science on per-day targets.
- I could not verify whether Lose It's "Calorie Bonus" is distinct from Calorie Schedule.
- Current RP Diet app behavior and Trainerize's 2026 status are unverified.

## Q3. Zero-sum display, presets, training-day linking, floors and warnings, user sentiment

### Takeaway
Zero-sum is enforced by redistributing across unlocked days (MacroFactor, Carbon) or by auto-lowering non-high days (Lose It, Avatar). Floors exist: MacroFactor's adjustable 1200 kcal default and Carbon's lean-body-mass floor. No app found offers presets like "weekend higher" beyond example-driven setup. No app automatically links targets to logged workouts. Users most often complain that "remaining" counters ignore the day's adjusted target, and they ask for medium days, training-day linking and rollover.

### Cited Findings
- MacroFactor collaborative and Carbon both use day locking, with the difference spread across unlocked days. — [MacroFactor Help 108](https://help.macrofactorapp.com/en/articles/108-how-to-adjust-calorie-targets-to-account-for-overages-or-to-roll-over-unused-calories); [Carbon blog](https://www.joincarbon.com/blog/weekly-calorie-budgeting-weekends-eating-out)
- Floors: MacroFactor's default is 1200 kcal/day, and the user can lower it. — [MacroFactor Help 34](https://help.macrofactorapp.com/en/articles/34-what-are-the-different-program-options-in-coached-mode). Carbon blocks moves below its LBM-based floor. — [Carbon Help 6059935](https://help.joincarbon.com/en/articles/6059935-why-won-t-the-calorie-planner-adjust)
- Generic guidance commonly cites 1200 kcal (women) and 1500 kcal (men) floors for low days and 2–3 high days. Suggested swings vary from about +20% above average to +10% / −20% around maintenance. — [SmartDietChoices guide](https://smartdietchoices.com/guides/calorie-cycling-for-weight-loss/); [Legion Athletics](https://legionathletics.com/calorie-cycling/) (non-app sources)
- Training-day linking: MFP users request goals tied to training days instead of weekdays. — [MFP community](https://community.myfitnesspal.com/en/discussion/10900866/macros-goal-setting-for-training-and-rest-day). Trainerize users request workout and non-workout macro goals. — [Trainerize ideas](https://ideas.abcfitness.com/forums/167887-coach-trainer-abc-trainerize/suggestions/35059897-have-different-daily-macro-goals-for-different-day). MacroFactor's examples are framed as "training days" but are weekday-picked. — [MacroFactor Help 34](https://help.macrofactorapp.com/en/articles/34-what-are-the-different-program-options-in-coached-mode)
- Multi-level demand: a Cronometer forum thread is titled "creating High, Medium and Low calorie days?". — [Cronometer forum](https://forums.cronometer.com/discussion/5289/creating-high-medium-and-low-calorie-days). Third-party carb-cycling templates use 2 high / 2–3 moderate / 2–3 low patterns. — [Precision Nutrition carb cycling](https://www.precisionnutrition.com/all-about-carb-cycling)
- Confusion: a Cronometer user with high, low and moderate days found the remaining-calories ring always counted from the base goal, so a day on target looked like an overage. Other users asked for day-to-day carry-over, which a moderator said doesn't exist. — [Cronometer forum: Calories remaining](https://forums.cronometer.com/discussion/5356/calories-remaining); [Carry over balance](https://forums.cronometer.com/discussion/comment/21242)
- Long-standing requests for per-day targets in Cronometer, which were later met by the Macro Scheduler. — [Cronometer forum: High/Low calorie days (2020)](https://forums.cronometer.com/discussion/2322/high-low-calorie-days)
- Calorie-banking apps (ForkFund, Deficitly) frame the weekly budget as "spend/save/earn" or a "Calorie Pot" saved for the weekend. Both are new with few reviews. — [ForkFund App Store](https://apps.apple.com/ca/app/forkfund/id6748026929); [Deficitly App Store](https://apps.apple.com/us/app/-/id6757638657)

### Inferences
- A clear "weekly budget used / remaining" display and per-day remaining counted against that day's adjusted target are the most important UX details. Getting the latter wrong is a documented source of confusion.
- Different-sized high days (and medium days) are a recurring, under-served request. Most zero-sum apps treat "high" as a single level.

### Gaps
- No r/MacroFactor, r/loseit or r/fitness threads surfaced in search, so Reddit sentiment is unverified.
- No screenshots or exact control types (slider vs stepper) were confirmed for any app's mobile editor.
- No evidence was found of any app offering one-tap presets ("weekend higher", "1 refeed day") as distinct UI options.
