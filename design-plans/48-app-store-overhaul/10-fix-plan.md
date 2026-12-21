# Round 10: fix what the phone shows, and give the box more hand-holding

From the user's phone screenshots on 21 Dec: there are still obvious UI faults, you wouldn't log a
training session by typing it, and the talk "doesn't fit right" and needs slightly more hand-holding.

## What is wrong

| Where | Fault |
|---|---|
| Home | The "−389 kcal adjusted / Done for today" card sits **above** the valley. |
| Home | "kcal left" collides with the pterodactyls in the sky. |
| Home | The weigh-in ask has a wide input, a floating "kg" and a shorter Save button, with a **second** text field under it. That's two inputs in one box. |
| App bar | On Food and Train, the dino floats in the middle of the bar next to the title. |
| Tab bar | The gold button shows a picture icon. The draft has a camera. |
| Train | "Log a session, or ask anything" invites typing a workout, and anything typed is sent off as **food**. The stalled-lift line has no answer to tap. |
| Talk | You type into a blank field with no idea what works. "Reading it…" then a read, with no sign of what happens next or that nothing is added until you tap. |

## The principle

**Each box has one job, and shows you how to do it.** A tab's box always offers the likely
answers as taps first. Typing is the fallback, and it says what it's for.

| Box | Job | Taps offered | Typing |
|---|---|---|---|
| Home, Food | Log food | Starter chips from your own data: "Same as Monday's lunch · 616", "Snap your plate", "Something new" | "What did you eat?" + photo |
| Train | Today's session decision | Stalled: "Swap Standing calf raise" (opens the block at it) / "Keep it this block". Late: "Move to today" / "Leave it". Otherwise: "Start Upper 1" | No field. A quiet "Ask about training" link opens an ask-only field (no food, no photo). |
| Progress | How it's going | "Am I on track?", "Why did my target change?", plus "Check in" / "Weigh in" when due | "Ask how it's going", ask-only |

## Hand-holding in the talk

1. **Starter chips** under an empty field (two or three, from your data, priced). Tapping one sends it.
2. **The read says what's next:** a small step strip "Read → Check → Add" with the current step lit, and one line under the read: "Nothing's added until you tap the gold button."
3. **A tip the first time only:** "Tell me what you ate in your own words, like 'chilli and rice, a big bowl'. Foods you've had before are free."
4. **Errors give a way forward,** never just red text:
   - not signed in → "Sign in";
   - free AI logs used up → "Search instead", which opens the normal log sheet with your words filled in, plus the Premium link;
   - no connection → "Try again".
5. **One input at a time.** While the box asks for a number (weigh-in), the type row hides.

## Fixes, in build order (one PR)

1. **Home layout:** the notes card moves under the box. The HUD hides the pterodactyls and gets a soft paper backing. The weigh-in becomes one 48 px row (input with a "kg" suffix, plus a matching Save), with the type row hidden while it asks.
2. **Chrome:** the app-bar dino moves to sit beside the settings cog, and the gold button gets the camera icon.
3. **Box modes:** `useBoxTalk({ mode: 'log' | 'ask' })`. Ask mode never estimates food and has no photo. Train's box gets answers and loses the field; Progress gets ask mode.
4. **Hand-holding:** starter chips, the step strip and "nothing's added" line, the first-time tip, errors with a next step.
5. **Seeing a real read:** a `?demo&mockai` flag (demo only) returns a canned estimate, so the AI path can be screenshotted and tested, not just the free path.
6. **Tests and screenshots** of every state at 390 px (Home, Food, Train, Progress, talk: chips, reading, read, added, error), then the user reviews before merging.
