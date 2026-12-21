# Round 4: one question at a time

Canvas: "Macrosaurus 48 · Foundations and Home", page "Round 4 · One question at a time".
Boards: `R4Why` (the reasoning), `R4Home` (interactive), `R4States` (the three moments side by side).

## The critique of round 3

Round 3's Home was the right idea, but it asked you to run your day from it.

- Chompers spoke in three places at once: the Ask field, its line and the drafts. It wasn't
  clear which one to answer.
- There were five timeline cards, each with its own buttons, so Home read as a to-do list.
- The timeline listed meals that Food already lists, which made two diaries.
- Planning dinner and pricing a pizza are good features, but they aren't the first screen's job.

## The goal

The goal is a logging habit built by talking to Chompers. Self-monitoring consistency is the
behaviour that tends to go with results (Burke et al., 2011, a systematic review). Habits form
through repetition in the same context, and missing one day didn't materially set people back
(Lally et al., 2010). So Home is built around one loop:

1. **Cue.** At your usual mealtime, Chompers asks one question in the box, and a notification
   asks the same thing.
2. **One answer.** You either tap the likely meal (your usual for this slot and weekday) or type,
   say or snap it.
3. **See it, then it counts.** Typed or spoken meals come back as lines with amounts. You log them
   all with one button, or fix a line.
4. **Reward.** The meal appears in the valley, the dino cheers, the numbers move and the week strip
   fills in. Undo stays available for a while.

## Home, top to bottom

- The bar shows the date and the gear.
- The valley is the hero. It shows kcal left as its HUD, the dino, and an icon for each meal
  logged today.
- The macro strip appears once.
- **The one dialogue box.** It holds Chompers' line, then the step content (suggested answers, or
  the parsed lines, or the logged note with Undo). The input row (type, mic, camera) is always at
  its foot. Asking and logging happen in the same place.
- "Logging this week" has seven days, with a bar for each meal logged. The note says "6 of the
  last 7 days", not a streak that breaks. A missed day is pale, never red.
- One "Next" row shows only the nearest of training, weigh-in and check-in.

## Where round 3's pieces went

| Round 3 | Round 4 |
| --- | --- |
| Timeline of meals | Food, as now. Home shows meals only as icons in the valley. |
| Drafted lunch card with "I ate this" | The first suggested answer in the box |
| Dinner pick, pizza, "what should I eat" | Asked in the same box. Nothing on Home until you ask. |
| Training, weight and check-in rows | One "Next" row |
| Ask field plus a separate Chompers line | Merged into the dialogue box |

## Fit with today's code

- The box is BuddyChatModal's logging, moved onto Home and limited to one exchange at a time.
- A suggested answer is "Same as yesterday", keyed by slot and weekday from your own log.
- The parsed lines are the existing Estimate call. "Log as lunch" writes through the same path as
  LogSheet.
- The week strip reads the existing day logs, so it needs no new data.
- The question changes by time of day: breakfast, lunch, dinner, then "anything else today?". Once
  the slot is filled, the box goes quiet and shows the logged note until the next slot.

## Open questions

- Should the gold A button stay in the tab bar when the box already has a camera? (Proposed: yes.
  A is the one-handed way in from any tab.)
- Should mealtimes be learnt from your log, or set in onboarding? (Proposed: learnt, with a
  default of 08:00, 12:30 and 18:30.)
