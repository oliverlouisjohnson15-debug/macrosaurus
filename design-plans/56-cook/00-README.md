# 56 · Cook: import it, share it, cook it, shop for it

Written against: `8fa7e90` (branch `claude/project-thread-h1qi2h`). Status: **design for feedback, no
app code yet**. Canvas: https://claude.ai/artifact/3VWcWdemiiEFgvmVt4rzjd (private to Olly).
Today's page: `before.png`.

## The ask

> i built cook a while ago and i think it needs a full /design and functionality overhaul

> so the inital goal of this was more to import reciepies from social media

> it bascially should import from social media log in database for other people to use then follow
> along cooking it like mob and shopping list like mob too

Four jobs, in that order: **import, shared library, cook along, shopping list.** The first draft led
with "what's for tonight" and leftovers. That was the wrong job and was replaced.

## How it works today (read from the code, production data not checked)

- **Import.** Tries the caption and subtitles, then the cover, then video frames, then audio (only if
  the server has `TRANSCRIBE_API_KEY`). YouTube, Instagram and TikTok only, no recipe sites. It can't
  read comments, carousels or a link in a bio. A full-screen loader blocks the app, then a form must
  be reviewed before saving.
- **Wrong advice on iPhone.** Everyone is told to tap Share and pick Macrosaurus. iOS doesn't offer a
  web app in the share sheet ([PWA iOS notes](https://firt.dev/notes/pwa-ios)). It works on Android.
- **Library.** `recipe_public` exists and sharing is on by default, but browsing is Premium only.
  A recipe needs calories before it can be shared, so a fresh import isn't shared when it's saved.
  Rows are keyed on the raw link, so tracking parameters make duplicates, and the latest submission
  wins, so one bad edit can replace a good recipe. Import never looks in the library first, so the AI
  reads the same video again for each person. Search says "ingredient" but doesn't search them.
- **Cook mode.** One timer, lost when the step changes. Ingredients sit in a drawer, not by the step.
- **Shopping list.** Has aisles and "for" labels, but changing servings rewrites the saved recipe and
  leaves the list alone.
- **Logging.** The planner's "Log" always logs to the first meal of the day.

## What the research says

| App or source | Model | What we take |
|---|---|---|
| [Mob](https://support.mob.co.uk/en/articles/11516801-mob-premium-features) ([App Store](https://apps.apple.com/gb/app/mob-meal-planner-and-recipes/id6670216494), [list](https://www.mob.co.uk/life/introducing-the-shopping-list)) | Step by step, with that step's ingredients, screen awake. List by aisle or by recipe, own items | All of it |
| Mob, [a competitor's review](https://olivi.ca/en/blog/mob-app-review) | Reports that changing servings or removing a recipe doesn't change the list | The list is worked out from the recipes, so it always follows |
| [ReciMe](https://www.recime.app/help/en/articles/11596425-import-from-instagram) | Caption, then audio, then the original site | Same order, and show which one worked |
| [Wellstockd](https://wellstockd.com/blog/best-app-to-save-recipes-from-instagram) | Recipes in comments and private posts fail | Say why it failed and offer the way through (a screenshot) |
| [Paprika](https://www.paprikaapp.com/help/v3/ios) | Scaling carries to the list, pantry items come off, timers found in the text | All three |
| [Buykx thesis](https://etheses.whiterose.ac.uk/id/eprint/5158) | Cooks found ingredient detail inside the step clearer, read ahead, and liked an overview | "You need now" on each step, plus All steps |

## The model

1. **One tap to import.** Paste and carry on. It reads in the background, several at a time.
2. **It reads everything it can**, in order, and stops at a whole recipe: caption, voice, screen.
3. **A guess is never hidden.** A missing amount is marked with why, and shows the calories it moves.
4. **Every import joins the library**, credited to the creator, never to the person who added it. One
   switch on the recipe keeps it private.
5. **Nobody reads the same video twice.** The library is checked first. A match is instant and costs
   no AI read.
6. **Cook along, one step at a time.** That step's ingredients, timers that keep running across steps,
   the video a tap away, screen on.
7. **One shopping list.** Same ingredient from two recipes is one line. Portions on the list drive the
   amounts. What you have in is left off, and shown as left off.
8. **Then it goes in the diary.** The last step logs what you had, to the meal you choose. This is
   what a recipe app can't do.

## Decisions

- Cook stays inside Food, on the Diary | Cook switch (plan 36).
- Paste is the page's one gold button. Android also gets the share sheet. iPhone is told to paste.
- The library is the page, not a tab behind a banner. "Everyone's | Yours" switches it.
- Meal plan and What you have in stay, under More.
- Failures sit in "Just in" with a next step. Nothing is a dead end.
- **Browsing the library stays Premium** (Olly's choice, 31 December 2026). A free account sees the
  blurred preview and "Try Premium free". What it pastes is always its own to open, cook and shop from.
- A free account that pastes a link the library already has gets that recipe at once. It brought the
  link, so this gives away nothing it couldn't import, and it saves an AI read. (Claude's reading of
  the choice above, easy to change.)

## Saved data

- `db.recipes`, `shopping_list`, `pantry`, `meal_plan` and `recipe.batch` keep their shape and read as
  they do now. New behaviour goes in new fields, written only by new edits.
- Old shopping lines with no recipe behind them stay as own items.
- Existing recipes keep their share setting. Nothing private becomes shared by this change.

## Build order, once approved

1. Library on the server: check Premium in `browse_recipes` itself (in the migrations any signed-in
   account can call it, and only the app hides the results), tidy links to one form, merge duplicates, check it before any AI read, stop
   a later edit replacing a good recipe, search ingredients.
2. Import in the background, with "Just in", guesses marked, and sharing once calories are known.
3. Cook home and recipe page.
4. Cook along, with logging at the end.
5. Shopping list worked out from recipes.
6. Recipe websites as a fourth source.

Server changes go live only with Olly's go-ahead. Recipes, creators and figures on the canvas are made up.
