# 54: Calories while you're away

**The ask.** Somebody on a Maintain goal had heavy days at Christmas, was away from the scale until
2 January, and wanted 2,200 a day with two big days. The app could not do it: a declared window eases
a pace, and Maintain has none. It had to be set by hand with dated targets and evening out switched off.

**The model.**
1. A declared window can carry a **named number** (`dayKcal`). It beats the pace, works on every goal,
   and never goes under the calorie floor. The only place a window may ask for less than usual.
2. Big days are **covered by the other days** or sit **on top** (`highFree`). On a pace the default is
   covered, because that keeps the pace true. On a named number it is on top, because the number was
   the ask. Both are priced on screen before choosing. On top means nothing to settle after the trip.
3. **Evening out and check-ins wait** (`pause`) when the number was named or the scale stays at home.
   Evening out starts clean the first day back: nothing before or during the trip is billed. A
   check-in is first due that same day.

**Back-compat.** All three fields are written only by new windows. One already saved, running or
finished, behaves exactly as it did.

**Where.** The same "What's coming up" flow (Settings and check-in): one more answer on the pace
question, one screen for the number, one choice under the big-day picker. `tests/away-calories.test.js`
pins all of it. The push sender mirrors the check-in rule, and needs deploying separately.

**Not built.** "It's already happened" for heavy days after the fact, and a welcome-home step.
