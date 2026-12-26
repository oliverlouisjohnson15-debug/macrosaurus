# 55 · Switch programme

The ask (2026-12-26): "Train looks broken, I can't change programmes", then "I want it to be easier to
see other programmes and select".

## What was wrong
1. The way to other programmes was a small "Programme" link, then a scroll, then "Programmes" at the foot.
2. Saved programmes listed everything you had run and gave no way to start any of it again.
3. Starting took two stacked sheets: the preview, then "When do you start?".
4. A four-line message from the buddy ran up behind the app bar and lost its first line.

## The model
1. The programme's name and **Switch** are the first thing on Train. The name opens the plan.
2. Programmes is one list in three groups: running now, run before (newest first), new to you. A
   programme is listed once. Only a block with a session logged counts as run before.
3. A row leads with days a week, because that is the first thing that rules a programme in or out.
4. The preview starts it. When, what it replaces and the button are at its foot.
5. Switching never asks to confirm. It says what happened, with Undo: the old programme runs again and the
   new one is removed (set aside instead, if something has been logged on it).
6. Running one again is a fresh copy with new session ids. One we still ship opens its current page;
   anything else is copied from the saved block.
7. On Train's page the buddy's stage grows to hold what is said.

Design: the "Train: switch programme" canvas.
