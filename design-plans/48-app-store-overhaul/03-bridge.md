# 48 · Round 3: the bridge

Canvas: https://claude.ai/artifact/XCRoNUJWxVv3uB9ncpsJCw (page "Round 3 · The bridge").

## The ask

> I don't love this, not sure how it would interact with the current app, but I think it's the
> right idea. Let's start another draft building towards it.

## The decision

Keep the app people know. The five tabs stay, and Food, Train and Progress keep their structure.
The cartridge's ideas land where they fit:

- **Home** (was Today) is the valley as a full-bleed hero, with kcal as its HUD and a macro strip
  under the ground line. Under that: "Ask or tell Chompers", one Chompers line, and **today as a
  timeline**. Breakfast is logged, lunch is drafted, training is at 18:00, dinner is Chompers' pick,
  and the check-in is due. Each row *is* the existing feature, and opens it.
- **A** replaces the + in the tab bar. It opens the camera first, and the photo result lands in the
  diary like any log. A menu goes through the eating-out flow from plan 47.
- **Drafts.** Chompers drafts your usual meal by weekday from your own log ("Same as yesterday",
  grown up). A draft stays pale, with "I ate this" / Change, on Home and in its slot in Food.
- **Ask** answers with priced choices ("Half a pizza: 145 left"). A choice lands on the timeline as
  a pale plan. Every change has an Undo.
- **Play** becomes the dino's profile. The fight and amber stop showing; their data stays readable.

The map board ("The bridge") lists every current screen and component (TodayHero, BuddyLine,
LogSheet, BuddyChatModal, FoodLog, FightModal, buddyInsight) and what changes in each.

## Steps towards the cartridge

1. **For launch:** this round. It all runs on today's code and AI calls.
2. **With the native app:** the dino on the Lock Screen and in widgets, hold A to talk, and
   notifications in Chompers' voice.
3. **If people live on Home:** fold the tabs into Start, and Home becomes the whole app.
