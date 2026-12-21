# Round 5: Chompers' box on every tab

Canvas page: "Round 5 · The box on every tab". Boards:
- `R5Pattern`: the rules.
- `R5Food`, `R5Train`, `R5Progress`: the three tabs.
- `R5Day`: Home through the day, four moments.
- `R5Home`: interactive. Its moment can be set in Tweaks.

## The pattern

Round 4's dialogue box becomes the one shared component. Each tab root gets one box, in the slot that
DESIGN.md's page rules already allow ("at most one buddy box").

**Parts, always in this order:**
1. Who and when: Chompers, a small dino and the time. On Home the box points at the dino in the
   valley instead.
2. One line, two lines at most.
3. The answers: the likely one first, with ▶ and its price, then one more option.
4. The check or the result. AI reads come back as lines to confirm. Once something counts, a note
   with Undo.
5. The type, talk or snap row, always at the foot.

**Rules:**
- One box per screen, with one question in it.
- It asks only what's due. When nothing is due, it shrinks to its line and the input.
- Asked once means answered. "Not today" and "Still eating" are full answers.
- The likely answer comes first, and every answer is priced.
- Nothing counts until you've seen it, and every result has Undo.
- Each question has one home, and a notification asks the same question as its tab.

| Tab | It asks | One-tap answers | Habit it shows |
| --- | --- | --- | --- |
| Home | Weigh in, the meal that's due, or "Is that the day?" | Usual meal, yesterday's weight (pale), Done for today | Days and meals logged |
| Food | Fill an empty slot on the day you're viewing, or fix a line by saying it | Last week's meal for the slot. "Change it" shows the before and after. | None, because it's the record |
| Train | Today's one decision: add load, swap a lift, or move the day | Yes, 102.5 kg (about 8 reps) or keep 100 kg | Sessions done in the programme |
| Progress | The check-in, with the week and a priced change | Eat 2,400 (+164) or keep 2,236, each with its kg a week | Days logged and weigh-ins |
| Profile | Nothing. Tap the dino. | | Growth comes from logging |

## Further changes to Home

- **It follows the clock.** A weigh-in in the morning, then the meal that's due, then "Is that the
  day?" in the evening. The evening answer uses the existing `dayClosed` / "Done for today", so the
  forecast banks the day straight away (app.jsx about line 4585).
- **The valley tells the time:** morning, evening glow, and night once the day is closed. Chompers
  rests at night.
- **Mealtimes are learnt from the log**, starting from 08:00, 12:30 and 18:30.
- **Pale until touched:** yesterday's weight is prefilled pale in the weigh-in, and turns solid once
  changed.
- **The "Next" row** shows only the nearest of training or check-in. The week strip opens Progress.

## What each tab loses

- **Train:** "Empty session" becomes something you ask in the box. Three rows stay.
- **Progress:** it goes from about 2.5 screens to one. The trend hero stays, the check-in moves into
  the box, and the two habit meters are new. "Am I eating to plan?", "Your plan" and "More" become
  rows.
- **Food:** the diary is unchanged. The box sits between the hero and the diary, and one help line
  at the foot says that you can change any line by saying it.

## Building it

1. Build `ChompersBox` as one component with these props:
   - `line`
   - `answers` (each with title, sub, price and onPick)
   - `check` (the parsed lines and confirm)
   - `result` (the note and undo)
   - `placeholder`
   - `onSubmit` (text, voice or photo)
2. Add a `useDueQuestion(tab)` hook. It returns the one question due for that tab, or null to show
   the quiet state. It's driven by mealtimes, `dayClosed`, the check-in schedule and today's
   session.
3. Build Home first, then Progress (the check-in flow already exists as a sheet), then Train, then
   Food's fix-by-voice. Fix-by-voice needs a new parse: "change X to Y" against today's entries.
