/*
 * game.js - Pure gamification logic (framework-free, unit-tested).
 * Streak maths (logged OR weighed days), buddy high-water/sleep, badge tiers,
 * per-user catch seeding, check-in rewards and fight-attempt gating.
 * app.jsx consumes this via the Game global; tests require() it directly.
 */
(function (root) {
  'use strict';

  // LOCAL calendar date maths (mirrors store.js so days match the user's actual day).
  function isoOf(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function shiftISO(d, n) { var x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return isoOf(x); }
  function daysBetween(aISO, bISO) { return Math.floor((new Date(bISO + 'T00:00:00') - new Date(aISO + 'T00:00:00')) / 86400000); }

  // FNV-1a string hash, the app's stable roll source.
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  // Per-user daily seed: stable for one user+date, diverges between users. An empty
  // salt reproduces the legacy date-only hash so pre-salt accounts don't shift.
  function seedFor(salt, date) { return hash(salt ? salt + '|' + date : date); }
  function makeSalt() { return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10); }

  // Consecutive ACTIVE days (a food log OR a weigh-in) ending today, with a monthly
  // "streak freeze" forgiving a single missed day per calendar month (auto-applied).
  // Returns the streak plus any newly frozen dates to persist.
  // `plannedSet` holds days inside a declared window (a holiday the user told us about at check-in).
  // Those days BRIDGE a run without extending it: a declared absence must not snap a streak, but
  // awarding days for it would pay people to declare holidays and the number would stop meaning
  // "days I showed up". They also must not spend the monthly freeze.
  function computeStreak(activeSet, frozenSet, today, plannedSet) {
    var planned = plannedSet || new Set();
    var monthUsed = {}; frozenSet.forEach(function (fd) { monthUsed[fd.slice(0, 7)] = true; });
    var d = (activeSet.has(today) || frozenSet.has(today) || planned.has(today)) ? today : shiftISO(today, -1);
    var streak = 0; var newFrozen = [];
    while (true) {
      if (activeSet.has(d) || frozenSet.has(d)) { streak++; d = shiftISO(d, -1); continue; }
      if (planned.has(d)) { d = shiftISO(d, -1); continue; }   // bridged, not counted
      var mo = d.slice(0, 7); var prev = shiftISO(d, -1);
      if (!monthUsed[mo] && (activeSet.has(prev) || frozenSet.has(prev) || planned.has(prev))) { monthUsed[mo] = true; newFrozen.push(d); streak++; d = prev; continue; }
      break;
    }
    return { streak: streak, newFrozen: newFrozen };
  }
  function freezeReady(frozenSet, today) { var mo = today.slice(0, 7); var ok = true; frozenSet.forEach(function (fd) { if (fd.slice(0, 7) === mo) ok = false; }); return ok; }

  // THE COMEBACK. Everyone misses days. A single miss is already forgiven silently by the monthly
  // freeze above, so a "comeback" only means something after a gap the freeze could not cover:
  // two or more missed days, then a day where they showed up again.
  //
  // The point is that returning has to PAY, immediately. Without this the buddy stays asleep for
  // WAKE_DAYS after a lapse, so someone coming back logs, sees nothing change, and leaves again -
  // punishing exactly the behaviour we want. A comeback wakes it the same day and mints Amber.
  // `gap` counts calendar days between the last active day and today, so a gap of 1 is yesterday
  // (no miss at all) and a gap of 2 is the one missed day the freeze already handles.
  var COMEBACK_MIN_GAP = 3;    // days since last active before a return reads as a comeback
  var COMEBACK_AMBER = 20;
  function comeback(lastActiveISO, today, activeToday) {
    if (!lastActiveISO || !activeToday || !today) return null;
    var gap = daysBetween(lastActiveISO, today);
    if (!(gap >= COMEBACK_MIN_GAP)) return null;
    return { lapsedDays: gap - 1, wake: true, amber: COMEBACK_AMBER };
  }

  // Buddy stage thresholds (art lives in app.jsx alongside the sprites).
  var STAGE_MINS = [0, 1, 3, 7, 14, 30];
  var WAKE_DAYS = 3;
  function stageIndex(streak) { var si = 0; STAGE_MINS.forEach(function (m, i) { if (streak >= m) si = i; }); return si; }
  // High-water buddy: the stage never falls back to the egg. After a break the buddy
  // shows its best-ever stage ASLEEP, and wakes once the new run reaches WAKE_DAYS
  // active days. The stage only ratchets up when the current run beats the high water.
  // `forceWake` is the comeback override (see `comeback` above): somebody returning from a real lapse
  // has their buddy wake THAT DAY rather than after WAKE_DAYS, because three days of logging with no
  // visible change is how a returning user leaves again.
  function buddyView(hwStage, streak, forceWake) {
    var cur = stageIndex(streak || 0);
    var hw = Math.max(hwStage || 0, cur);
    var asleep = !forceWake && cur < hw && (streak || 0) < WAKE_DAYS;
    return { stage: hw, cur: cur, asleep: asleep, wakeIn: asleep ? WAKE_DAYS - (streak || 0) : 0, ratchet: cur > (hwStage || 0) };
  }
  /* GROWTH BY TOTAL ACTIVE DAYS (design 48, note 08). The streak no longer drives growth: Chompers
     grows with every active day you have ever had (a food log, a weigh-in or a session) and never
     shrinks or naps after a gap, so a missed day costs nothing. Stages already reached are kept by
     the high-water `hwStage`. Hatchling 1, Younglin 7, Saurling 30, Veloci 90, Rexosaur 180. */
  var GROWTH_MINS = [0, 1, 7, 30, 90, 180];
  function growthIndex(activeDays) { var si = 0; GROWTH_MINS.forEach(function (m, i) { if ((activeDays || 0) >= m) si = i; }); return si; }
  function growthView(hwStage, activeDays) {
    var cur = growthIndex(activeDays);
    var hw = Math.max(hwStage || 0, cur);
    var next = hw + 1 < GROWTH_MINS.length ? GROWTH_MINS[hw + 1] : null;
    return { stage: hw, cur: cur, asleep: false, wakeIn: 0, ratchet: cur > (hwStage || 0), days: activeDays || 0, nextAt: next };
  }
  /* THE LIVING VALLEY (design 48, note 07). Only logging moves it, never what or how much was eaten.
     Water is this week: days with food logged in the last seven, so 0 is a dry spring, 1 a trickle,
     2-3 a pool, 4-5 a stream, 6-7 a river (-1..3). Green is all time: days with food logged ever,
     ferns at 7, cycads and horsetails at 30, a grove at 90 (0..3), and it never goes away. Life
     follows: dragonflies once water runs, Vita at 30 days, pterosaurs at 90. A declared rest (a diet
     break or a pause) holds the water where it was, so a skipped day costs nothing. */
  var WATER_NAMES = ['a dry spring', 'a trickle', 'a pool', 'a stream', 'a river'];
  function waterLevel(n) { n = n || 0; return n <= 0 ? -1 : n === 1 ? 0 : n <= 3 ? 1 : n <= 5 ? 2 : 3; }
  function greenLevel(n) { n = n || 0; return n >= 90 ? 3 : n >= 30 ? 2 : n >= 7 ? 1 : 0; }
  function valleyState(o) {
    o = o || {};
    var week = Math.max(0, Math.min(7, o.daysLast7 || 0));
    var total = Math.max(0, o.daysTotal || 0);
    var held = o.resting && o.heldWeek != null ? Math.max(week, o.heldWeek) : week;
    var water = waterLevel(held);
    var green = greenLevel(total);
    var nextGreen = total < 7 ? 7 : total < 30 ? 30 : total < 90 ? 90 : null;
    return {
      week: held, total: total, water: water, green: green, resting: !!o.resting,
      waterName: WATER_NAMES[water + 1],
      dragonflies: water >= 1 ? (water >= 2 ? 2 : 1) : 0,
      vita: total >= 30, pteros: total >= 90,
      nextGreen: nextGreen,
    };
  }
  /* What the valley has gathered, oldest first, for Chompers' field notes. Each note is a thing that
     lives in the valley and the logged day it came on. `loggedDates` is the sorted list of days with
     food logged; the date of the Nth logged day is when the Nth-day milestone arrived. */
  function valleyNotes(loggedDates) {
    var ds = (loggedDates || []).slice().sort();
    var at = function (n) { return ds.length >= n ? ds[n - 1] : null; };
    var out = [];
    if (at(1)) out.push({ k: 'spring', title: 'The spring first ran', day: 1, date: at(1) });
    if (at(7)) out.push({ k: 'ferns', title: 'Ferns at the pool', day: 7, date: at(7) });
    if (at(30)) out.push({ k: 'cycads', title: 'Cycads and horsetails', day: 30, date: at(30) });
    if (at(30)) out.push({ k: 'vita', title: 'Vita moved in', day: 30, date: at(30) });
    if (at(90)) out.push({ k: 'grove', title: 'A grove and a gingko', day: 90, date: at(90) });
    if (at(90)) out.push({ k: 'pteros', title: 'Pterosaurs came over', day: 90, date: at(90) });
    var next = ds.length < 7 ? { day: 7, title: 'Ferns' } : ds.length < 30 ? { day: 30, title: 'Cycads, horsetails and a neighbour' } : ds.length < 90 ? { day: 90, title: 'A grove and pterosaurs' } : null;
    return { notes: out.reverse(), next: next };
  }

  /* OUTFITS WITHOUT A SHOP (design 48, note 08). Amber and the shop are off the screen, so an aura
     you have not bought comes with time instead: each one opens at a number of active days. Anything
     already owned stays owned, and Premium's monthly auras stay Premium's. */
  var OUTFIT_DAYS = { aura_ember: 7, aura_frost: 14, aura_spark: 30, aura_bloom: 45, aura_toxic: 60, aura_static: 90, aura_molten: 120, aura_veil: 180 };
  function outfitsFor(owned, activeDays, isPremium, monthKey) {
    var have = owned || [];
    var out = [];
    COSMETICS.forEach(function (c) {
      if (c.kind !== 'aura') return;
      if (c.gate === 'premium') {
        if (c.month && monthKey && c.month > monthKey) return;
        out.push({ id: c.id, name: c.name, desc: c.desc, open: have.indexOf(c.id) >= 0 || !!isPremium, premium: true, at: null });
        return;
      }
      var at = OUTFIT_DAYS[c.id] || 180;
      out.push({ id: c.id, name: c.name, desc: c.desc, open: have.indexOf(c.id) >= 0 || (activeDays || 0) >= at, premium: false, at: at });
    });
    return out.sort(function (a, b) { return (a.premium - b.premium) || ((a.at || 0) - (b.at || 0)); });
  }
  /* FREE AI READS (design 48, note 08). Logging in the box tries your own foods first, which is
     free; photos and sentences it can't match are AI logs, FREE_AI_MONTHLY a month on the free plan.
     Kept at 10 (not 3 a day) so Premium stays the way to log by photo freely. */
  var FREE_AI_MONTHLY = 10;
  function aiReadsLeft(usedThisMonth, isPremium) { return isPremium ? Infinity : Math.max(0, FREE_AI_MONTHLY - (usedThisMonth || 0)); }

  // The growth stage that deserves a celebration right now, or null. `stageSeen` is the highest stage
  // already celebrated (db.buddy.stageSeen). A NULL stageSeen means the account predates the marker,
  // so we return null rather than firing a retroactive moment for growth the user has long since had;
  // the caller seeds stageSeen to the current stage once, and every rise after that is celebrated.
  function stageUp(stage, stageSeen) {
    if (stageSeen == null) return null;
    var s = stage || 0;
    return s > stageSeen ? s : null;
  }

  // ---- Buddy as a companion: bond, mood and needs (the Tamagotchi layer) ----
  // BOND is relationship warmth over a trailing window: recent good eating raises it,
  // neglect lets it cool. It takes one "quality" object per elapsed day in the window
  // (or null for a day with no log). Effort elsewhere is never wasted (the dex persists);
  // the bond itself can cool, which is what makes the buddy feel alive without punishing.
  var BOND_WINDOW = 30;
  var BOND_HEARTS = [15, 40, 65, 88];   // score needed for hearts 1..4 (of 4)
  function dayBondPoints(q) {
    if (!q || !q.logged) return 0;
    var p = 1;                          // showed up and logged
    if (q.proteinHit) p += 1;
    if (q.fiberHit) p += 0.5;
    if (q.perfect) p += 1.5;
    return p;                           // 0..4 points for one day
  }
  function buddyBond(recentQ) {
    var win = (recentQ || []).slice(-BOND_WINDOW);
    if (!win.length) return { score: 0, hearts: 0, maxHearts: BOND_HEARTS.length, toNext: BOND_HEARTS[0] };
    var got = 0; for (var i = 0; i < win.length; i++) got += dayBondPoints(win[i]);
    var score = Math.max(0, Math.min(100, Math.round(got / (win.length * 4) * 100)));
    var hearts = 0; BOND_HEARTS.forEach(function (t) { if (score >= t) hearts++; });
    var next = hearts < BOND_HEARTS.length ? BOND_HEARTS[hearts] : null;
    return { score: score, hearts: hearts, maxHearts: BOND_HEARTS.length, toNext: next == null ? 0 : next - score };
  }
  // MOOD: one word for how the buddy is right now, from the nap state and today's eating.
  function buddyMood(asleep, loggedToday, todayQ) {
    if (asleep) return 'asleep';
    if (!loggedToday) return 'sluggish';
    if (todayQ && todayQ.perfect) return 'thriving';
    if (todayQ && todayQ.proteinHit && todayQ.kcalIn) return 'content';
    if (todayQ && todayQ.kcalOver) return 'stuffed'; // well over calories: full and lazy
    return 'peckish';                                 // logged but under / not on target yet
  }
  // EVOLUTION (Gen 2 friendship): the buddy evolves along its species line only when it has
  // BOTH grown (cumulative quality days = level) AND is well cared for (bond hearts). Sequential
  // (no skipping) and computed as an eligibility; the caller stores it high-water so a cooled
  // bond never de-evolves an already-evolved buddy. `ats` = the species' per-stage day
  // thresholds, `heartReqs` = hearts needed for each stage. Returns the eligible stage (0..N).
  function buddyEvoStage(level, hearts, ats, heartReqs) {
    var reqs = heartReqs || [];
    var n = 0;
    for (var k = 0; k < (ats || []).length; k++) {
      if ((level || 0) >= ats[k] && (hearts || 0) >= (reqs[k] || 0)) n = k + 1; else break;
    }
    return n;
  }

  // FEED LOOP: what the buddy is craving = the first macro target not yet met today, in priority
  // order. Turns the day's macro gap into a thing to feed it. null once it is well fed.
  function buddyCraving(todayQ) {
    if (!todayQ) return 'firstmeal';
    if (!todayQ.proteinHit) return 'protein';
    if (!todayQ.fiberHit) return 'fibre';
    if (!todayQ.kcalIn) return 'fuel';
    return null;
  }

  // THE ONE OPEN LOOP. buddyCraving names what the buddy wants; this says how far away it is, so the
  // day has exactly ONE thing that reads as unfinished instead of four bars all part-full. Same
  // priority order as buddyCraving, so the number on the card and the word from the buddy can never
  // point at different macros. Returns null on a finished day: one thing outstanding, or nothing.
  //
  // The closing point is the FULL target, not dayQuality's 90% scoring floor. The two answer
  // different questions - dayQuality asks "was this a good day, for the dex", this asks "what is
  // left to do" - and closing at the full number keeps the line honest against the bar beside it.
  // Being over on calories is not unfinished, so `fuel` only opens while still under.
  function oneThing(d) {
    if (!d || !d.logged) return { key: 'firstmeal', label: 'First meal', remaining: null, unit: '', pct: 0 };
    var steps = [
      { key: 'protein', label: 'Protein', have: +d.protein || 0, need: +d.proteinTarget || 0, unit: 'g' },
      { key: 'fibre', label: 'Fibre', have: +d.fiber || 0, need: +d.fiberTarget || 0, unit: 'g' },
      { key: 'fuel', label: 'Calories', have: +d.kcal || 0, need: +d.kcalTarget || 0, unit: 'kcal' },
    ];
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      if (s.need > 0 && s.have < s.need) {
        return { key: s.key, label: s.label, remaining: Math.ceil(s.need - s.have), unit: s.unit,
                 pct: Math.max(0, Math.min(100, Math.round(s.have / s.need * 100))) };
      }
    }
    return null;
  }

  // THE BUDDY IS NEVER SPEECHLESS. Every ranked thing the buddy might say (a weigh-in ask, the
  // morning read, a lesson, the coach line) can legitimately come back empty on a settled day, and
  // the world card then rendered as a sprite standing on a bare floor band with a dead slab under
  // it - which is exactly what looked broken about it. So the dialogue box always has a line, and
  // when there is genuinely no business to raise, that line invites the thing the buddy is now FOR:
  // being talked to. Not filler - the one action the empty state should be pointing at.
  //
  // Deterministic per (user, day) so it cannot reshuffle under a re-render, and so a screenshot of
  // a given day is reproducible. Keep every line short enough for two lines at 390px, in the
  // buddy's own voice, and phrased as an opening rather than a demand.
  var IDLE_LINES = [
    'Nothing outstanding. Tell me what you ate and I’ll do the maths.',
    'All quiet. Snap a photo of your next meal and I’ll work it out.',
    'You’re on top of it. Ask me what to eat next if you fancy.',
    'Day’s going well. Say the word and I’ll log something for you.',
    'Nothing from me today. I’m here if you want to talk it through.',
    'Looking good. Describe your next meal and I’ll take it from there.',
  ];
  function idleLine(salt, date) { return IDLE_LINES[seedFor(salt || '', date || '') % IDLE_LINES.length]; }

  // ---- THE BUDDY SOUNDS LIKE ITSELF: the personality axis, finally on screen ----
  // Every buddy has been given one of six personalities since it hatched, and not one of them has
  // ever reached a word of copy: a plucky dinosaur and a dozy one delivered the morning read in the
  // same voice, on the same day, forever. That is what "the coaching is generic" means in practice.
  // The FACTS stay shared and deterministic (the numbers, the advice, the band); what varies is the
  // last clause, the bit a companion would actually say.
  //
  // Three tone buckets, because a sign-off pinned to the wrong news is worse than none at all:
  //   cheer  - it went well, or the day is a good one to push
  //   gentle - a short night, a missed goal, a day to go easy on. Never scolds, never guilts.
  //   steady - neutral business as usual
  // Keep every line SHORT (it is appended to a full sentence and has to fit two lines at 390px),
  // British, first person from the dinosaur, and free of em dashes (build.mjs throws on those).
  var VOICE_SIGNOFFS = {
    plucky: {
      cheer: ['Right, let’s have it.', 'I’m buzzing, come on.', 'Told you we had it in us.'],
      gentle: ['We’ll come back swinging tomorrow.', 'No shame in a slow one.', 'Still in this, you and me.'],
      steady: ['Keep chipping away, I’m on it.', 'One good move and we’re flying.', 'I’m ready when you are.'],
    },
    steady: {
      cheer: ['Nice and steady, just how I like it.', 'That’s the rhythm, keep it.', 'Good work, no fuss.'],
      gentle: ['Tomorrow’s another go.', 'Nothing’s broken, we carry on.', 'Slow is fine, stopping isn’t.'],
      steady: ['Same again today and we’re golden.', 'Steady wins this, it always has.', 'I’ll keep pace with you.'],
    },
    greedy: {
      cheer: ['Now, about breakfast.', 'Brilliant. Feed me and it’s perfect.', 'Great news, and I’m still hungry.'],
      gentle: ['A decent meal fixes most things.', 'Let’s eat properly today and see.', 'I’d start with something warm.'],
      steady: ['Keep the meals coming, I’ll do the maths.', 'What’s next on the menu?', 'I’m thinking about lunch already.'],
    },
    gentle: {
      cheer: ['So pleased for you.', 'That’s lovely to see.', 'You’ve earned a good day.'],
      gentle: ['Be kind to yourself today.', 'That’s alright, honestly.', 'Rest is allowed, you know.'],
      steady: ['I’m here either way.', 'No pressure from me.', 'We’ll take it as it comes.'],
    },
    brave: {
      cheer: ['Let’s go and take today.', 'Nothing’s stopping us now.', 'Straight at it, then.'],
      gentle: ['Even I need a quiet one sometimes.', 'Regroup today, charge tomorrow.', 'Courage is showing up again.'],
      steady: ['Hold the line today.', 'Nothing dramatic, just forward.', 'I’ll take point, you follow.'],
    },
    dozy: {
      cheer: ['I’d celebrate, but I’m cosy.', 'Marvellous. Waking up for this.', 'Even I’m impressed, and I’m asleep.'],
      gentle: ['Naps are underrated, take one.', 'Early night, I’ll join you.', 'A quiet day it is, then.'],
      steady: ['Slow and sleepy still counts.', 'I’ll doze, you carry on.', 'Wake me when there’s food.'],
    },
  };
  var VOICE_TONES = ['cheer', 'gentle', 'steady'];
  // Stable per (user, day, tone): the same day re-rendered says the same thing, so a screenshot is
  // reproducible and the line cannot reshuffle under the reader.
  //
  // `slot` is which line of a multi-line read this is (sleep 0, steps 1, readiness 2). The morning
  // read can legitimately want the same tone twice - a short night AND a missed step goal are both
  // gentle - and hearing the identical sign-off twice on one small screen is precisely the canned
  // feeling this exists to remove. Adding the slot AFTER the hash rather than into it makes the
  // three lines of one read provably different rather than usually different: with three lines in
  // each pool, slots 0..2 land on three distinct indices whatever the seed.
  function buddySignoff(personality, tone, salt, date, slot) {
    var pools = VOICE_SIGNOFFS[personality] || VOICE_SIGNOFFS.steady;
    var pool = pools[tone] || pools.steady;
    return pool[(seedFor(salt || '', (date || '') + '#' + tone) + (+slot || 0)) % pool.length];
  }

  // ---- Fight 2.0: macros are types, with a matchup triangle and a weekly boss weakness ----
  // Types cycle power > guard > swift > renew > power; balanced is neutral both ways.
  var FIGHT_TYPES = ['power', 'guard', 'swift', 'renew'];
  var TYPE_BEATS = { power: 'guard', guard: 'swift', swift: 'renew', renew: 'power' };
  var BIOME_TYPE = { protein: 'power', fat: 'guard', carb: 'swift', fibre: 'renew', apex: 'balanced', nursery: 'balanced', mythic: 'balanced' };
  var TYPE_MACRO = { power: 'protein', guard: 'fat', swift: 'carbs', renew: 'fibre' };
  function typeForBiome(biome) { return BIOME_TYPE[biome] || 'balanced'; }
  function typeMult(atk, def) {
    if (!atk || !def || atk === 'balanced' || def === 'balanced') return 1;
    if (TYPE_BEATS[atk] === def) return 1.25;   // super-effective
    if (TYPE_BEATS[def] === atk) return 0.8;    // resisted
    return 1;
  }
  // A rival/boss's type, deterministic from its name so it is stable week to week.
  function typeForName(name) { return FIGHT_TYPES[hash(String(name || '')) % FIGHT_TYPES.length]; }
  // The weekly boss's weakness = the type you should field / the macro you should eat to exploit it.
  function bossWeakness(weekKey) { return FIGHT_TYPES[seedFor('boss', weekKey) % FIGHT_TYPES.length]; }
  // Your week's loadout: protein days -> Power, fibre days -> Heal, perfect days -> Special (capped).
  function weeklyLoadout(proteinDays, fibreDays, perfectDays) {
    return { power: Math.min(3, proteinDays || 0), heal: Math.min(3, fibreDays || 0), special: Math.min(1, perfectDays || 0) };
  }
  // Attack multiplier your buddy fights at: the type matchup, plus a boss-weakness bonus when you
  // field the beating type OR ate the weakness macro enough days this week.
  function fightAtkMult(buddyType, oppType, isBoss, weaknessExploited) {
    var m = typeMult(buddyType, oppType);
    if (isBoss && weaknessExploited) m *= 1.35;
    return Math.round(m * 100) / 100;
  }
  // Pre-fight stance: the player's one tactical choice, read against the matchup. Press trades
  // defence for attack, Dig in the reverse, Steady is neutral.
  var STANCE_MULT = { press: { atk: 1.2, def: 0.85 }, steady: { atk: 1, def: 1 }, dig: { atk: 0.85, def: 1.2 } };
  function stanceMult(stance) { return STANCE_MULT[stance] || STANCE_MULT.steady; }
  var SPECIAL_ATK = 1.3;   // a spent perfect-day Special adds this attack multiplier for the bout

  // Day/night affinity (Gen 2 Espeon/Umbreon): the path the buddy takes is set by the clock at
  // the moment it evolves, i.e. whether you tend to hit your macros by day or after dark. Day is
  // 06:00-17:59, night is 18:00-05:59.
  function dayNightAffinity(hour) { return (hour >= 6 && hour < 18) ? 'day' : 'night'; }

  // NEEDS: three 0..1 meters topped up by eating well. Fed = logged today, Nourished =
  // today's macro balance, Energy = current streak toward a full week.
  function buddyNeeds(loggedToday, todayQ, streak) {
    var flags = todayQ ? [todayQ.proteinHit, todayQ.carbHit, todayQ.fatHit, todayQ.kcalIn, todayQ.fiberHit] : [];
    var hit = 0; flags.forEach(function (f) { if (f) hit++; });
    return {
      hunger: loggedToday ? 1 : 0.12,
      nourish: todayQ ? hit / 5 : (loggedToday ? 0.1 : 0),
      energy: Math.max(0, Math.min(1, (streak || 0) / 7)),
    };
  }

  // Badge tracks (Avatar-style): 5 tiers, level = tiers already reached.
  var BADGE_TIERS = [1, 3, 6, 12, 24];
  function badgeTier(count, tiers) {
    var t = tiers || BADGE_TIERS; var n = count || 0;
    var level = 0; t.forEach(function (x) { if (n >= x) level++; });
    var next = level < t.length ? t[level] : null;
    var prev = level > 0 ? t[level - 1] : 0;
    var progress = next == null ? 1 : Math.max(0, Math.min(1, (n - prev) / (next - prev)));
    return { level: level, max: t.length, next: next, prev: prev, progress: progress };
  }

  // Guaranteed check-in catch: a boosted pool that is at least rare-eligible
  // (every completed check-in, any outcome, catches from here). Deterministic per user+date.
  var CHECKIN_POOL = ['flexor', 'noodon', 'buttron', 'frondo', 'veloci', 'platealon', 'triceros'];
  function checkinCatch(salt, date) {
    var h = seedFor(salt, date + '#checkin');
    var pool = CHECKIN_POOL.slice();
    if (h % 14 === 0) pool.push('rexosaur'); // same rexosaur cadence as daily catches, per-user
    return { id: pool[h % pool.length], shiny: seedFor(salt, date + '#cishiny') % 11 === 0 };
  }

  /* ---- THE BOSS IS YOUR WORST HABIT, WEARING A FACE ----
     The weekly boss's weakness used to be `bossWeakness(weekKey)`, a hash of the week number, which
     meant the one mechanic in the whole game that asks the user to eat a specific thing pointed
     somewhere arbitrary. The app already knows which macro they habitually miss. Pointing the
     weakness at that turns "beat the boss" into "fix the thing you keep missing", which is the only
     honest reason for a nutrition tracker to have a boss at all.

     `quals` is a list of dayQuality objects (nulls allowed for unlogged days), oldest last or first,
     order does not matter. A fortnight is the window: long enough that one bad week does not pick
     the target, short enough to follow someone who has just fixed their protein. */
  var MACRO_TYPE = { protein: 'power', fat: 'guard', carbs: 'swift', fibre: 'renew' };
  var WEAKNESS_DAYS = 3;        // days of the weakness macro this week before the 1.35x is live
  var WEAKNESS_WEEK = 7;        // the track on the boss panel is a week long
  function macroHitCounts(quals) {
    var c = { protein: 0, fat: 0, carbs: 0, fibre: 0 }, n = 0;
    (quals || []).forEach(function (q) {
      if (!q || !q.logged) return;
      n++;
      if (q.proteinHit) c.protein++;
      if (q.fatHit) c.fat++;
      if (q.carbHit) c.carbs++;
      if (q.fiberHit) c.fibre++;
    });
    return { counts: c, days: n };
  }
  // The macro missed most often. Ties break in a fixed order rather than randomly, so the boss does
  // not flicker between two equally-missed macros from one render to the next. Fibre first because
  // it is the one most people are furthest from and the one the engine cares about most.
  var MACRO_ORDER = ['fibre', 'protein', 'carbs', 'fat'];
  function weakestMacro(quals) {
    var r = macroHitCounts(quals);
    if (!r.days) return 'fibre';                 // nothing logged yet: fibre is the safe first ask
    var best = null, bestRate = 2;
    MACRO_ORDER.forEach(function (m) {
      var rate = r.counts[m] / r.days;
      if (rate < bestRate - 1e-9) { bestRate = rate; best = m; }
    });
    return best || 'fibre';
  }
  // Everything the boss panel needs: which type it is weak to, the macro that feeds that type, how
  // many days of it have landed this week, and whether the bonus is already live.
  //   `fortnight` = quality objects for the trailing 14 days (picks the target)
  //   `week`      = quality objects for this week so far (fills the track)
  function bossPlan(fortnight, week) {
    var macro = weakestMacro(fortnight);
    var key = macro === 'fibre' ? 'fiberHit' : macro === 'protein' ? 'proteinHit' : macro === 'carbs' ? 'carbHit' : 'fatHit';
    var hit = 0;
    (week || []).forEach(function (q) { if (q && q[key]) hit++; });
    return {
      macro: macro,
      type: MACRO_TYPE[macro],
      daysHit: Math.min(WEAKNESS_WEEK, hit),
      daysNeeded: WEAKNESS_DAYS,
      daysTotal: WEAKNESS_WEEK,
      live: hit >= WEAKNESS_DAYS,
      mult: hit >= WEAKNESS_DAYS ? 1.35 : 1,
    };
  }
  // Days left in the boss's week, counting today. The week turns over on Monday, same as the app's
  // other weekly surfaces.
  function bossDaysLeft(todayISO) {
    var dow = new Date(todayISO + 'T00:00:00').getDay();   // 0 Sun .. 6 Sat
    return dow === 0 ? 1 : 8 - dow;
  }

  /* ---- TODAY'S CHARGES: the join between this afternoon's lunch and tonight's fight ----
     Every other number on the battle screen is a rolling seven day window, which is why what someone
     ate today barely moved the fight and the game could not be a reason to eat well this afternoon.
     Charges are earned by TODAY alone and spent in TONIGHT's fight, and that is the whole point.
     They are earned, never bought, and a fight with none plays exactly as it always did. */
  var CHARGE_META = [
    { key: 'power', label: 'POWER', earn: 'protein hit', need: 'hit protein', mult: 1.55 },
    { key: 'heal', label: 'HEAL', earn: 'fibre hit', need: 'hit fibre', heal: 0.22 },
    { key: 'special', label: 'SPECIAL', earn: 'a perfect day', need: 'a perfect day', mult: 2.1 },
  ];
  function chargesToday(q) {
    var got = { power: !!(q && q.proteinHit), heal: !!(q && q.fiberHit), special: !!(q && q.perfect) };
    got.count = (got.power ? 1 : 0) + (got.heal ? 1 : 0) + (got.special ? 1 : 0);
    return got;
  }

  // Fight gating: one ladder attempt per day, and only on a day with food logged.
  function fightGate(lastAttemptDate, loggedToday, today) {
    if (lastAttemptDate === today) return { can: false, reason: 'used' };
    if (!loggedToday) return { can: false, reason: 'nolog' };
    return { can: true, reason: null };
  }

  // Trailing chain of check-ins completed on schedule: each at most 9 days after the previous.
  function checkinChainLen(dates) {
    if (!dates || !dates.length) return 0;
    var ds = dates.slice().sort();
    var n = 1;
    for (var i = ds.length - 1; i > 0; i--) {
      if (daysBetween(ds[i - 1], ds[i]) <= 9) n++; else break;
    }
    return n;
  }

  // In-range check-in: the cycle's actual weekly change landed within 0.1 kg/wk of the
  // target rate (a hold-on-goal passes via the same maths with target 0).
  function checkinInRange(actualKgPerWk, targetKgPerWk) {
    if (actualKgPerWk == null || targetKgPerWk == null || isNaN(actualKgPerWk) || isNaN(targetKgPerWk)) return false;
    return Math.abs(actualKgPerWk - targetKgPerWk) <= 0.1;
  }

  // Migratory creature: unique logged days inside a calendar month ('YYYY-MM').
  function monthlyLogCount(dates, ym) {
    var seen = {}; var n = 0;
    (dates || []).forEach(function (d) { if (d && d.slice(0, 7) === ym && !seen[d]) { seen[d] = true; n++; } });
    return n;
  }

  // Weekly Breakthrough (a Pokemon GO style Research Breakthrough): a rolling 7-stamp
  // meter. Each logged day adds one stamp; every 7 logged days earns a Breakthrough
  // reward. Counting starts from a per-user baseline (the logged-day count when the
  // feature first ran) so existing history never dumps a pile of rewards at once.
  var BREAKTHROUGH_GOAL = 7;
  function breakthroughState(totalLoggedDays, base) {
    var earned = Math.max(0, (totalLoggedDays || 0) - (base || 0));
    return {
      stamps: earned % BREAKTHROUGH_GOAL,          // 0..6, position on the current card
      goal: BREAKTHROUGH_GOAL,
      earnedDays: earned,                          // logged days since the baseline
      breakthroughs: Math.floor(earned / BREAKTHROUGH_GOAL), // total breakthroughs unlocked
      toNext: BREAKTHROUGH_GOAL - (earned % BREAKTHROUGH_GOAL), // logged days until the next one
    };
  }
  // The guaranteed rare-or-better catch a Breakthrough awards. Deterministic per user and
  // breakthrough index, with a boosted shiny chance so the reward always feels special.
  var BREAKTHROUGH_POOL = ['flexor', 'veloci', 'platealon', 'triceros'];
  function breakthroughCatch(salt, n) {
    var h = seedFor(salt, 'breakthrough#' + n);
    var pool = BREAKTHROUGH_POOL.slice();
    if (h % 8 === 0) pool.push('rexosaur'); // an occasional legendary
    return { id: pool[h % pool.length], shiny: seedFor(salt, 'btshiny#' + n) % 6 === 0 };
  }

  // Monthly Expedition (a rotating collection set, like a spotlight event): each calendar month
  // features one creature to chase, the same for everyone, caught by reaching a quality-day goal
  // that month. A fresh monthly hook and a guaranteed route to a creature you might not land otherwise.
  var EXPEDITION_POOL = ['veloci', 'platealon', 'triceros', 'flexor', 'noodon', 'buttron', 'frondo', 'rexosaur', 'aurora'];
  function monthlyFeatured(monthYm) { return EXPEDITION_POOL[seedFor('expedition', monthYm) % EXPEDITION_POOL.length]; }
  var EXPEDITION_GOAL = 12;
  function expeditionState(qualityDaysThisMonth) {
    var got = Math.max(0, qualityDaysThisMonth || 0);
    return { goal: EXPEDITION_GOAL, days: Math.min(got, EXPEDITION_GOAL), ready: got >= EXPEDITION_GOAL, toGo: Math.max(0, EXPEDITION_GOAL - got) };
  }

  // Egg incubation (a Pokemon GO style egg): a single egg always incubates, its "distance" is
  // QUALITY days (days you logged, hit protein and landed calories), so it rewards eating well
  // rather than just showing up. Eggs come in 2 / 5 / 10-day tiers; rarer tiers hatch rarer
  // creatures. One hatches, the next appears, forever.
  var EGG_TIERS = [2, 5, 10];
  function eggProgress(qualityDaysElapsed, tier) {
    var q = Math.max(0, qualityDaysElapsed || 0);
    return { steps: Math.min(q, tier), tier: tier, ready: q >= tier, toGo: Math.max(0, tier - q) };
  }
  // The tier of the next egg to appear, weighted toward the quicker tiers. Deterministic per user + index.
  function nextEggTier(salt, n) { var r = seedFor(salt, 'eggtier#' + n) % 100; return r < 55 ? 2 : r < 88 ? 5 : 10; }
  // What a tier hatches into. Tiers map to rarity bands; the 10-day egg can crack a legendary.
  var EGG_POOL = {
    2: ['dinky', 'pebble', 'protops', 'carbo', 'fatzilla', 'sprowl'],
    5: ['noodon', 'buttron', 'frondo', 'flexor'],
    10: ['veloci', 'platealon', 'triceros', 'flexor'],
  };
  function eggHatch(salt, tier, n) {
    var pool = (EGG_POOL[tier] || EGG_POOL[2]).slice();
    var h = seedFor(salt, 'egg#' + tier + '#' + n);
    if (tier >= 10 && h % 6 === 0) pool.push('rexosaur');
    var shinyMod = tier >= 10 ? 5 : tier >= 5 ? 8 : 12; // rarer tiers shine more often
    return { id: pool[h % pool.length], shiny: seedFor(salt, 'eggshiny#' + tier + '#' + n) % shinyMod === 0, tier: tier };
  }

  // Sleep (a Pokemon Sleep style morning encounter): a night's sleep earns a SCORE, and the score
  // powers a morning catch whose rarity climbs with how well you slept. It rewards recovery, a third
  // signal alongside showing up (breakthrough) and eating well (eggs). Each catch also carries a
  // "sleep style" collected into a small style dex. All deterministic per user + wake date.
  var SLEEP_STYLES = ['Dozing', 'Snoozing', 'Slumbering'];
  // Sleep duration is judged against the SCIENCE, not a user-set target: adults need 7-9 hours a night
  // (Hirshkowitz 2015, National Sleep Foundation consensus). Rather than pinning "full credit" to a single
  // 8h point, we credit the WHOLE recommended 7-9h band in full - hitting the guideline is the thing the
  // duration component rewards, and docking someone for sleeping 7h (squarely in range) was the old model's
  // biggest unrealism. Below 7h duration ramps down to a 4.5h floor; above 9h a gentle taper treats
  // habitual over-sleep as a soft negative (long sleep tracks worse outcomes / fragmented rest, so 11h+ is
  // not "better" than 8h). Nothing editable feeds any of this.
  var SLEEP_RECOMMENDED_MIN = 420;  // 7h -> full duration credit begins (bottom of the recommended band)
  var SLEEP_RECOMMENDED_MAX = 540;  // 9h -> full duration credit ends (top of the recommended band)
  var SLEEP_DURATION_FLOOR = 270;   // 4.5h -> no duration credit below this (severe short sleep)
  var SLEEP_OVERSLEEP_FLOOR = 660;  // 11h -> over-sleep taper bottoms out here (retains 75% of duration credit)
  var SLEEP_RECOMMENDED_FULL = 480; // 8h, a "reference full night" kept for the stage-less catch-score fallback
  // Sleep score 0..100, evidence-based and modelled on the common duration / quality / restoration
  // split (~duration 45, quality 55; typical real nights cluster 72-83). We can't measure restlessness or
  // sleeping-HR restoration from Google Health stage minutes, so those points are routed into the signals
  // we CAN measure, and deep / REM are scored against their clinical healthy ranges (deep/N3 ~13-23% of
  // sleep, REM ~20-25%; sleep efficiency >=85% is "good"). Points: duration 45, efficiency 20, REM 18, deep 17.
  //   - Duration 45: time asleep vs the recommended range; full across 7-9h, 0 below 4.5h, tapering to 75%
  //     credit by 11h+ (over-sleep is a soft negative, never a bonus).
  //   - Efficiency 20: asleep / time-in-bed; 0 at 78%, full at very-healthy >=93% (85%+ is "good", per the sleep-efficiency literature).
  //   - REM 18 / Deep 17: share of sleep; full credit only at the good end of the healthy band, 0 well below.
  // The QUALITY ramps (efficiency, REM, deep) are deliberately STRICT so the score keeps its discriminative
  // power: crediting the recommended duration range in full lifts a solid-but-ordinary night into the good
  // band (high 70s / low 80s, matching real-world spread), while 90+ still demands genuinely excellent
  // efficiency and architecture rather than just time in bed.
  // A stage-less night returns null on purpose (no measured architecture to judge) so callers show raw
  // hours instead of a fabricated number. Refs: sleep architecture NCBI NBK19956, duration/efficiency Hirshkowitz 2015
  // (pubmed 29073412), long-sleep risk Jike 2018 (pmid 28890167). `durationMin` = time asleep; `stages` = { deep, rem, light, awake } minutes. Pure.
  // sleepScore() is the thin wrapper returning just the number, so the score the UI shows and the breakdown
  // it explains can never drift. Returns { score, hasStages, durationMin, asleepMin, awakeMin,
  // eff, deepShare, remShare, parts:[{key,label,points,max,detail}] }.
  function sleepScoreParts(durationMin, stages) {
    var dur = Number(durationMin) || 0;
    var out = { score: null, hasStages: false, durationMin: Math.max(0, Math.round(dur)),
      asleepMin: 0, awakeMin: 0, eff: null, deepShare: null, remShare: null, parts: [] };
    if (dur <= 0) { out.score = 0; return out; }
    var deep = stages ? (Number(stages.deep) || 0) : 0, rem = stages ? (Number(stages.rem) || 0) : 0;
    var light = stages ? (Number(stages.light) || 0) : 0, awake = stages ? (Number(stages.awake) || 0) : 0;
    var asleep = deep + rem + light;
    var total = asleep + awake;
    if (asleep > 0 && total > 0) {
      var clamp01 = function (v) { return Math.max(0, Math.min(1, v)); };
      // Duration: full across the recommended 7-9h band, ramping down below 7h to a 4.5h floor, then a
      // gentle over-sleep taper above 9h (bottoming at 75% credit by 11h+). Rewarding the whole guideline
      // range - not a single 8h point - is the key realism fix: a 7h night no longer reads as a shortfall.
      var durComp;
      if (dur >= SLEEP_RECOMMENDED_MIN && dur <= SLEEP_RECOMMENDED_MAX) {
        durComp = 45;                                                 // 7-9h: full credit (hit the guideline)
      } else if (dur < SLEEP_RECOMMENDED_MIN) {
        durComp = 45 * clamp01((dur - SLEEP_DURATION_FLOOR) / (SLEEP_RECOMMENDED_MIN - SLEEP_DURATION_FLOOR)); // 0 at <=4.5h -> full at 7h
      } else {
        durComp = 45 * (1 - 0.25 * clamp01((dur - SLEEP_RECOMMENDED_MAX) / (SLEEP_OVERSLEEP_FLOOR - SLEEP_RECOMMENDED_MAX))); // >9h taper, floors at 0.75*45 by 11h
      }
      // Quality ramps stay strict: full credit only at the GOOD end of each range, so ordinary quality
      // earns partial credit and 90+ needs a genuinely excellent night rather than just time in bed.
      var eff = asleep / total;                                        // fraction of the night actually asleep
      var effComp = 20 * clamp01((eff - 0.78) / (0.93 - 0.78));        // 0 at <=78%, full at very-healthy >=93% (85%+ is the healthy threshold, 90%+ excellent)
      var deepShare = deep / asleep, remShare = rem / asleep;
      var remComp = 18 * clamp01((remShare - 0.12) / (0.22 - 0.12));   // 0 at <=12%, full at healthy >=22%
      var deepComp = 17 * clamp01((deepShare - 0.09) / (0.18 - 0.09)); // 0 at <=9%, full at healthy >=18%
      out.hasStages = true;
      out.asleepMin = Math.round(asleep); out.awakeMin = Math.round(awake);
      out.eff = eff; out.deepShare = deepShare; out.remShare = remShare;
      out.parts = [
        { key: 'duration', label: 'Time asleep', points: Math.round(durComp), max: 45, detail: Math.round(dur / 6) / 10 + 'h asleep (full credit across the recommended 7-9h)' },
        { key: 'efficiency', label: 'Efficiency', points: Math.round(effComp), max: 20, detail: Math.round(eff * 100) + '% of the night asleep' },
        { key: 'rem', label: 'REM sleep', points: Math.round(remComp), max: 18, detail: Math.round(remShare * 100) + '% of sleep (healthy 20-25%)' },
        { key: 'deep', label: 'Deep sleep', points: Math.round(deepComp), max: 17, detail: Math.round(deepShare * 100) + '% of sleep (healthy 13-23%)' },
      ];
      out.score = Math.max(0, Math.min(100, Math.round(durComp + effComp + remComp + deepComp)));
      return out;
    }
    out.asleepMin = Math.round(dur); // stage-less: we know the hours but nothing about quality
    return out; // score stays null -> callers fall back to showing hours
  }
  function sleepScore(durationMin, stages) { return sleepScoreParts(durationMin, stages).score; }
  // Score -> rarity band. Every night above the floor still catches something (Pokemon Sleep always
  // gives an encounter); better sleep just reaches rarer pools.
  function sleepBand(score) { var s = Number(score) || 0; return s < 50 ? 'poor' : s < 75 ? 'ok' : s < 90 ? 'good' : 'great'; }
  // Which sleep style a night reads as: from the deep+REM share when stages exist, else the score.
  function sleepStyleFor(score, stages) {
    var total = stages ? (Number(stages.deep) || 0) + (Number(stages.rem) || 0) + (Number(stages.light) || 0) + (Number(stages.awake) || 0) : 0;
    if (total > 0) {
      var frac = ((Number(stages.deep) || 0) + (Number(stages.rem) || 0)) / total;
      return frac < 0.25 ? 'Dozing' : frac < 0.45 ? 'Snoozing' : 'Slumbering';
    }
    var s = Number(score) || 0; return s < 60 ? 'Dozing' : s < 85 ? 'Snoozing' : 'Slumbering';
  }
  // Rarity-banded morning pools (reuse existing creature ids), rarer as sleep improves.
  var SLEEP_POOL = {
    poor: ['dinky', 'pebble', 'sprowl', 'carbo'],
    ok: ['protops', 'fatzilla', 'noodon', 'buttron'],
    good: ['frondo', 'flexor', 'noodon', 'buttron'],
    great: ['veloci', 'platealon', 'triceros', 'flexor'],
  };
  var SLEEP_SHINY_MOD = { poor: 14, ok: 11, good: 8, great: 5 }; // better sleep shines more often
  function sleepCatch(salt, date, band) {
    var b = SLEEP_POOL[band] ? band : 'poor';
    var pool = SLEEP_POOL[b].slice();
    var h = seedFor(salt, 'sleep#' + date);
    if (b === 'great' && h % 7 === 0) pool.push('rexosaur'); // a great night can rouse a legendary
    return { id: pool[h % pool.length], shiny: seedFor(salt, 'sleepshiny#' + date) % (SLEEP_SHINY_MOD[b] || 14) === 0 };
  }

  // ---- Readiness (our own recovery score) --------------------------------------------------------
  // No wearable exposes a readiness score through the Google Health API, so we build one the evidence-based
  // way the recovery-score literature does: baseline-RELATIVE signals (each judged against the user's own rolling
  // average, never an absolute target), weighted with HRV dominant, degrading gracefully to whatever data
  // we actually have. HRV carries the most weight because nocturnal RMSSD is the best-validated autonomic
  // recovery marker (Buchheit 2014; Plews 2013, pubmed 23852425) and it drives most recovery scores;
  // resting HR and sleep corroborate; SpO2 and load are thin/noisy so they only ever MODIFY an
  // anchored score, never produce one (a 96% SpO2 or an easy step day must not pin readiness at 100).
  // Weights when all present: HRV 40, sleep 25, RHR 20, SpO2 7 (modifier), load 8 (modifier).
  // inputs (all optional; needs at least one anchor to return a score): {
  //   sleepScore,           // last night, 0..100
  //   hrv, hrvBaseline,     // ms RMSSD, today vs personal baseline   -> higher = more recovered
  //   rhr, rhrBaseline,     // bpm, today vs baseline                 -> lower  = more recovered
  //   spo2,                 // nightly average blood-oxygen %          -> an illness / desaturation flag
  //   load, loadBaseline,   // yesterday's steps vs baseline (a big day tilts to rest)
  //   tempDev               // nightly skin-temp deviation from baseline (deg C), an illness flag (unused today)
  // }
  var READY_WEIGHTS = { sleep: 0.25, hrv: 0.40, rhr: 0.20, spo2: 0.07, load: 0.08 };
  // The full, itemised readiness calculation. readinessScore() is the thin wrapper returning just the
  // number, so what the UI shows and what it explains stay in lockstep. Returns:
  //   { score, anchored, anchorCount, tempPenaltyApplied, signals: [{ key, label, weightPct, present,
  //     value(0..100|null), modifierOnly, note }] }
  // score is null until at least one ANCHOR (sleep quality, HRV or resting HR) is present. A signal is
  // always listed whether present or not, with a note saying what it would take to light it up.
  function readinessParts(inp) {
    inp = inp || {};
    var sum = 0, weights = 0, anchored = false;
    function clamp01(v) { return Math.max(0, Math.min(1, v)); }
    var signals = [];
    // HRV balance (anchor, dominant). lnRMSSD vs baseline: raw RMSSD is right-skewed, so we compare the
    // LOG of today's value to the log of the baseline (the field standard, Plews/Buchheit). A logistic
    // maps that log-ratio to 0..1: at baseline ~0.5, ~+28% RMSSD ~0.8, ~-20% ~0.2.
    if (isFinite(inp.hrv) && isFinite(inp.hrvBaseline) && Number(inp.hrv) > 0 && Number(inp.hrvBaseline) > 0) {
      var hd = Math.log(Number(inp.hrv) / Number(inp.hrvBaseline)); var hvv = clamp01(1 / (1 + Math.exp(-6 * hd)));
      sum += READY_WEIGHTS.hrv * hvv; weights += READY_WEIGHTS.hrv; anchored = true;
      signals.push({ key: 'hrv', label: 'HRV balance', weightPct: 40, present: true, value: Math.round(hvv * 100), modifierOnly: false, note: "Last night's HRV (lnRMSSD) vs your rolling baseline." });
    } else signals.push({ key: 'hrv', label: 'HRV balance', weightPct: 40, present: false, value: null, modifierOnly: false, note: 'Needs a wearable that reports HRV.' });
    // Sleep quality (anchor). A stage-less night gives no sleepScore, so this stays dark until stages land.
    if (isFinite(inp.sleepScore)) {
      var sv = clamp01((Number(inp.sleepScore) || 0) / 100); sum += READY_WEIGHTS.sleep * sv; weights += READY_WEIGHTS.sleep; anchored = true;
      signals.push({ key: 'sleep', label: 'Sleep quality', weightPct: 25, present: true, value: Math.round(sv * 100), modifierOnly: false, note: "Last night's sleep score." });
    } else signals.push({ key: 'sleep', label: 'Sleep quality', weightPct: 25, present: false, value: null, modifierOnly: false, note: 'Needs a night with sleep stages. An hours-only night has no quality to score.' });
    // Resting HR (anchor). Lower than baseline is better; a sustained +3-7 bpm rise flags fatigue/illness
    // (pmc PMC11235883). ~10% below baseline spans most of the range; weaker evidence than HRV, so half.
    if (isFinite(inp.rhr) && isFinite(inp.rhrBaseline) && inp.rhrBaseline > 0) {
      var rd = (Number(inp.rhrBaseline) - Number(inp.rhr)) / Number(inp.rhrBaseline); var rv = clamp01(0.5 + rd * 5);
      sum += READY_WEIGHTS.rhr * rv; weights += READY_WEIGHTS.rhr; anchored = true;
      signals.push({ key: 'rhr', label: 'Resting HR', weightPct: 20, present: true, value: Math.round(rv * 100), modifierOnly: false, note: 'Today vs your rolling baseline. A rise above baseline signals fatigue.' });
    } else signals.push({ key: 'rhr', label: 'Resting HR', weightPct: 20, present: false, value: null, modifierOnly: false, note: 'Needs a wearable that reports resting heart rate.' });
    // Blood oxygen (modifier only, never an anchor). For healthy users a stable >=95% carries little
    // day-to-day signal; its value is as an illness / desaturation flag, and consumer SpO2 is noisy, so it
    // only trims an already-anchored score. Full at >=95%, 0 by ~91% (pmc PMC6594211).
    if (isFinite(inp.spo2) && Number(inp.spo2) > 0) {
      var ov2 = clamp01((Number(inp.spo2) - 91) / (95 - 91)); sum += READY_WEIGHTS.spo2 * ov2; weights += READY_WEIGHTS.spo2;
      signals.push({ key: 'spo2', label: 'Blood oxygen', weightPct: 7, present: true, value: Math.round(ov2 * 100), modifierOnly: true, note: Math.round(Number(inp.spo2) * 10) / 10 + '% overnight. A low night trims the score as an illness flag.' });
    } else signals.push({ key: 'spo2', label: 'Blood oxygen', weightPct: 7, present: false, value: null, modifierOnly: true, note: 'Needs a wearable that reports overnight SpO2.' });
    // Recent load (modifier only, never an anchor). At/under baseline is fine; a big spike tilts to rest.
    if (isFinite(inp.load) && isFinite(inp.loadBaseline) && inp.loadBaseline > 0) {
      var ov = Math.max(0, (Number(inp.load) - Number(inp.loadBaseline)) / Number(inp.loadBaseline)); var lv = clamp01(1 - Math.min(ov, 1) * 0.6);
      sum += READY_WEIGHTS.load * lv; weights += READY_WEIGHTS.load;
      signals.push({ key: 'load', label: 'Recent load', weightPct: 8, present: true, value: Math.round(lv * 100), modifierOnly: true, note: "Yesterday's steps vs baseline. Only shapes the score once a recovery signal anchors it." });
    } else signals.push({ key: 'load', label: 'Recent load', weightPct: 8, present: false, value: null, modifierOnly: true, note: 'From your recent daily steps.' });

    var anchorCount = signals.filter(function (s) { return s.present && !s.modifierOnly; }).length;
    var out = { score: null, anchored: anchored, anchorCount: anchorCount, tempPenaltyApplied: false, signals: signals };
    if (!weights || !anchored) return out; // nothing (or only thin modifier proxies) to score yet
    var score = sum / weights; // renormalise to whatever signals are present
    if (isFinite(inp.tempDev)) { score -= Math.min(Math.abs(Number(inp.tempDev)) / 1.0, 1) * 0.15; out.tempPenaltyApplied = true; } // illness knock
    out.score = Math.max(0, Math.min(100, Math.round(score * 100)));
    return out;
  }
  function readinessScore(inp) { return readinessParts(inp).score; }
  // Dino-flavoured bands. Apex = roaring and ready; Drowsy = a recovery day, not a failure.
  function readinessBand(score) { if (score == null) return null; var s = Number(score); if (!isFinite(s)) return null; return s >= 80 ? 'apex' : s >= 55 ? 'prowling' : 'drowsy'; }
  var READY_BAND = { apex: { label: 'High', blurb: 'Roaring and ready. Push today.' }, prowling: { label: 'Steady', blurb: 'Steady. A normal day.' }, drowsy: { label: 'Low', blurb: 'Recover. Go gentle today.' } };
  // The daily Fight buff a readiness band grants. Good sleep + recovery earns a real edge; a rough night
  // gives a defensive, self-healing stance so a recovery day still helps rather than only punishing.
  function readinessBuff(score) {
    var band = readinessBand(score);
    if (band === 'apex') return { band: band, atk: 1.15, def: 1.0, heal: 0, label: 'Well rested' };
    if (band === 'drowsy') return { band: band, atk: 0.9, def: 1.15, heal: 0.1, label: 'Recovering' };
    return { band: band || 'prowling', atk: 1.0, def: 1.0, heal: 0, label: 'Steady' };
  }
  // A "primed" morning bonus catch: an extra, rarer encounter you only earn on an Apex-readiness
  // morning, so genuinely good recovery is rewarded in the dex (distinct from the sleep-style catch).
  // Deterministic per user + date.
  var PRIMED_POOL = ['veloci', 'platealon', 'triceros', 'flexor', 'aurora'];
  function primedCatch(salt, date) {
    var h = seedFor(salt, 'primed#' + date);
    var pool = PRIMED_POOL.slice();
    if (h % 6 === 0) pool.push('rexosaur'); // a great recovery day can rouse a legendary
    return { id: pool[h % pool.length], shiny: seedFor(salt, 'primedshiny#' + date) % 5 === 0 };
  }

  // ---- Daily Hunt: a small, deterministic-per-day mini-boss, tuned easier than the weekly boss ----
  // The visual roster lives in app.jsx; here we pick a STABLE index + type + power for a date so the
  // same hunt shows all day and differs day to day (power 2..4 vs the weekly boss's 6..7).
  function dailyHunt(date, rosterLen) {
    var n = Math.max(1, rosterLen || 1);
    return {
      idx: seedFor('dailyhunt', date) % n,
      type: FIGHT_TYPES[seedFor('dailytype', date) % FIGHT_TYPES.length],
      power: 2 + (seedFor('dailypow', date) % 3), // 2..4
    };
  }
  // Daily hunt is available once per calendar day.
  function dailyReady(lastDailyDate, today) { return lastDailyDate !== today; }
  // Daily-clear streak: consecutive days you beat the hunt. Beating it the very next day extends the
  // streak; a gap of more than a day gently resets to 1 (never below, never a punishment).
  function dailyStreakNext(lastDailyDate, curStreak, today) {
    if (!lastDailyDate) return 1;
    if (lastDailyDate === today) return curStreak || 1; // already counted today
    return daysBetween(lastDailyDate, today) === 1 ? (curStreak || 0) + 1 : 1;
  }

  // ---- Amber: the spendable currency, an APPEND-ONLY LEDGER so it merges conflict-free (like catch_log) ----
  // Never store Amber as a bare mutable number: the state merge unions append-only collections, so a
  // ledger of {id, date, delta, reason} entries can never be lost or double-counted. Balance = sum(delta).
  // `welcome` is the signup stake: nobody should reach the home screen holding zero of the app's
  // currency, so the shop reads as a place they already have a stake in rather than a locked door.
  var AMBER_REWARDS = { welcome: 50, daily: 15, dailyStreakBonus: 10, weekly: 60, weeklyFirst: 25, ladderRung: 5, perfectDay: 8, dailyLog: 10, forage: 15, comeback: COMEBACK_AMBER };
  // The daily hunt pays a little; every 5th clear in a row tops up, so consistency compounds.
  function amberDailyReward(streak) {
    var base = AMBER_REWARDS.daily;
    if (streak > 0 && streak % 5 === 0) base += AMBER_REWARDS.dailyStreakBonus;
    return base;
  }
  function amberBalance(ledger) {
    var b = 0; (ledger || []).forEach(function (e) { b += (e && Number(e.delta)) || 0; });
    return Math.max(0, Math.round(b));
  }

  /* ---- FORAGING: the buddy does something while you are not looking ----
     Every other reward in this app is settled in the same breath as the action that earned it, which
     makes the second open of a day worth nothing: the message ladder has already said its one thing
     and there is no state left that can change. Foraging is the one loop that spans a gap. Land the
     day's targets, send the buddy out, and it is genuinely AWAY for a few hours - the world renders
     without it - then it comes back carrying Amber and a line.
     Three rules hold it honest:
       1. It is EARNED, not a timer you can start whenever. `ready` requires the day's targets to be
          met, which is the same Game.oneThing test the rest rung uses, so the two can never disagree
          about what a good day is.
       2. It is SENT, not automatic. The buddy vanishing at the exact moment you succeed reads as a
          punishment; being asked to send it reads as the reward it is.
       3. It CANNOT be lost. There is no window to miss and no decay - `back` waits indefinitely
          until it is claimed, and claiming is idempotent through the Amber ledger. A loop that
          punishes you for closing the app is not a reason to open it.
     Pure: takes the stored record, a clock and the day's state, returns what to render. */
  var FORAGE_MS = 3 * 60 * 60 * 1000;   // three hours: long enough to be a real gap, short enough to land the same day
  function forageView(forage, nowMs, opts) {
    var o = opts || {};
    var f = forage || null;
    var today = o.today || '';
    var dur = o.durationMs || FORAGE_MS;
    // A record from an earlier day is spent history; each day gets one trip.
    if (f && f.date === today) {
      if (f.claimed) return { status: 'done' };
      var returnsAt = Number(f.returnsAt) || 0;
      if (nowMs < returnsAt) return { status: 'away', returnsAt: returnsAt, msLeft: returnsAt - nowMs };
      return { status: 'back', returnsAt: returnsAt, amber: AMBER_REWARDS.forage };
    }
    // No trip today. Offer one only once the day is genuinely landed.
    if (o.landed) return { status: 'ready', durationMs: dur };
    return { status: 'idle' };
  }
  // The record to store when the buddy is sent out. Separate from forageView so the caller never has
  // to know the shape, and so the duration is overridable for the demo switch.
  function forageStart(todayISO, nowMs, durationMs) {
    return { date: todayISO, startedAt: nowMs, returnsAt: nowMs + (durationMs || FORAGE_MS), claimed: false };
  }

  // ---- Shop: spend Amber on buddy cosmetics. Prices are pure and stable. ----
  // Three slots, one equipped item each, all drawn in app.jsx (art lives beside the sprites):
  //   aura  - an FX glow around the buddy sprite (AURA_GLOW)
  //   scene - the terrarium backdrop the buddy stands in (SCENE_ART)
  //   prop  - a single pixel decoration on the terrarium floor (PROP_ART)
  // Emoji hats/faces read poorly over 24x24 pixel art, so worn cosmetics stay out; scenes and props
  // dress the habitat instead, which is art we already have and scales without new sprite work.
  // Ownership lives in db.buddy.cosmetics (unioned on merge, so a purchase can never be lost); which
  // of the owned items is actually worn lives in db.buddy.equipped (see equippedFor).
  /* Six slots, not three. The old catalogue was thirteen items worth about 2,000 Amber against an
     income of roughly 30 a day, so a committed user owned all of it inside a month and every reward
     after that was confetti for a currency that bought nothing. Three new slots (arena, banner,
     flourish) are things only ever seen in a FIGHT, which is why they are worth selling separately
     from the terrarium, and the habitat upgrades below are permanent, stacking, and priced as
     savings goals rather than impulse buys. Income is deliberately unchanged: the problem was never
     that people earn too little, it is that there was nothing left to want.
     `gate` is what has to be true to see it at all (see gateMet): a prestige level, a cleared
     ladder, or a founding member flag. */
  var COSMETIC_KINDS = ['aura', 'scene', 'prop', 'arena', 'banner', 'flourish'];
  var COSMETIC_KIND_META = {
    aura: { label: 'Auras', blurb: 'Worn one at a time' },
    scene: { label: 'Terrarium scenes', blurb: 'The backdrop it lives in' },
    prop: { label: 'Terrarium props', blurb: 'One decoration on the floor' },
    arena: { label: 'Arenas', blurb: 'The backdrop of a fight' },
    banner: { label: 'Banners', blurb: 'A standard behind your fighter' },
    flourish: { label: 'Victory flourishes', blurb: 'What a win looks like' },
  };
  var COSMETICS = [
    { id: 'aura_ember', name: 'Ember Aura', kind: 'aura', price: 180, desc: 'A warm ember glow that follows your buddy.' },
    { id: 'aura_frost', name: 'Frost Aura', kind: 'aura', price: 180, desc: 'A cool blue shimmer that trails your buddy.' },
    { id: 'aura_spark', name: 'Spark Aura', kind: 'aura', price: 220, desc: 'A golden sparkle that dances around your buddy.' },
    { id: 'aura_toxic', name: 'Toxic Aura', kind: 'aura', price: 220, desc: 'An eerie green haze, for the apex predator.' },
    { id: 'scene_fern', name: 'Fern Hollow', kind: 'scene', price: 140, desc: 'A green, overgrown clearing full of soft light.' },
    { id: 'scene_dusk', name: 'Dusk Ridge', kind: 'scene', price: 160, desc: 'Warm evening sun sinking behind the ridge.' },
    { id: 'scene_tar', name: 'Tar Pit', kind: 'scene', price: 200, desc: 'Bubbling tar under a smoky orange sky.' },
    { id: 'scene_frost', name: 'Frost Cavern', kind: 'scene', price: 200, desc: 'Pale blue ice, still and very quiet.' },
    { id: 'scene_aurora', name: 'Aurora Basin', kind: 'scene', price: 260, desc: 'Northern lights rippling over a still, violet basin.' },
    { id: 'prop_fern', name: 'Fern', kind: 'prop', price: 90, desc: 'A leafy fern for the corner of the terrarium.' },
    { id: 'prop_rock', name: 'Standing Stone', kind: 'prop', price: 110, desc: 'A weathered boulder to bask against.' },
    { id: 'prop_cycad', name: 'Cycad', kind: 'prop', price: 140, desc: 'A broad prehistoric palm, good for shade.' },
    { id: 'prop_nest', name: 'Nest Egg', kind: 'prop', price: 160, desc: 'A spare egg, kept safe beside your buddy.' },
    // New auras
    { id: 'aura_bloom', name: 'Verdant Bloom', kind: 'aura', price: 240, desc: 'Soft leaves drifting up around it.' },
    { id: 'aura_static', name: 'Static Charge', kind: 'aura', price: 260, desc: 'Crackling white arcs, brief and sharp.' },
    { id: 'aura_molten', name: 'Molten Core', kind: 'aura', price: 300, gate: 'prestige1', desc: 'Glowing from within, embers falling.' },
    { id: 'aura_veil', name: 'Aurora Veil', kind: 'aura', price: 340, gate: 'prestige2', desc: 'Ribbons of green and violet light.' },
    // New scenes
    { id: 'scene_marsh', name: 'Moonlit Marsh', kind: 'scene', price: 260, desc: 'Still water, reeds, fireflies, a pale moon.' },
    { id: 'scene_canyon', name: 'Fern Canyon', kind: 'scene', price: 300, desc: 'Stacked ledges, four falls, ferns on every shelf.' },
    { id: 'scene_ember', name: 'Ember Desert', kind: 'scene', price: 280, desc: 'Low sun, red ridges, saguaro in silhouette.' },
    { id: 'scene_star', name: 'Starfield', kind: 'scene', price: 360, gate: 'prestige1', desc: 'Night, a crescent moon, glowing spores in the grass.' },
    // New props
    { id: 'prop_trough', name: 'Feeding Trough', kind: 'prop', price: 130, desc: 'A stone bowl. It fills up on a well fed day.' },
    { id: 'prop_log', name: 'Log Perch', kind: 'prop', price: 140, desc: 'A fallen log your buddy can sit on.' },
    { id: 'prop_spring', name: 'Hot Spring', kind: 'prop', price: 200, desc: 'A steaming pool with gentle bubbles.' },
    { id: 'prop_skull', name: 'Fossil Skull', kind: 'prop', price: 220, gate: 'belt', desc: 'A big skull, half buried in the ground.' },
    // Arenas: only ever seen in a fight
    { id: 'arena_pit', name: 'The Pit', kind: 'arena', price: 0, desc: 'A bare dirt ring. Where every fight starts.' },
    { id: 'arena_bone', name: 'Bone Yard', kind: 'arena', price: 200, desc: 'Ribs and skulls half sunk in sand.' },
    { id: 'arena_ash', name: 'Ash Ring', kind: 'arena', price: 240, desc: 'Volcanic grit with embers drifting across.' },
    { id: 'arena_ice', name: 'Frozen Lake', kind: 'arena', price: 260, desc: 'Cracked ice under a cold blue light.' },
    { id: 'arena_colosseum', name: 'The Colosseum', kind: 'arena', price: 360, gate: 'prestige1', desc: 'Stone tiers and a crowd of tiny pixel dinos.' },
    // Banners: a standard planted behind your fighter
    { id: 'banner_streak', name: 'Streak Banner', kind: 'banner', price: 180, desc: 'Carries your streak, and gains a gold mark every 10 days.' },
    { id: 'banner_hunter', name: "Hunter's Pennant", kind: 'banner', price: 200, desc: 'A torn flag with a notch for each daily streak.' },
    { id: 'banner_champion', name: "Champion's Standard", kind: 'banner', price: 320, gate: 'belt', desc: 'Heavy and gold trimmed. Unmistakable.' },
    { id: 'banner_founder', name: "Founder's Colours", kind: 'banner', price: 0, gate: 'founder', desc: 'The founding member palette, yours to keep.' },
    // Victory flourishes: what a win looks like
    { id: 'flourish_roar', name: 'Roar', kind: 'flourish', price: 0, desc: 'Rears up and roars. Where every win starts.' },
    { id: 'flourish_stomp', name: 'Stomp', kind: 'flourish', price: 160, desc: 'Lands hard, and a ring of dust rolls out.' },
    { id: 'flourish_confetti', name: 'Confetti Burst', kind: 'flourish', price: 180, desc: 'Pixel confetti, the same as a milestone.' },
    { id: 'flourish_meteor', name: 'Meteor', kind: 'flourish', price: 300, gate: 'prestige1', desc: 'A streak crosses the sky behind it.' },
    // PATRON AURAS (PREMIUM_GROWTH_PLAN.md §4): one new one each month for Premium supporters, free
    // to claim. Cosmetic only: nothing here makes the free game worse or a fight easier. A released
    // one stays claimable for good, so joining late never means missing out on what came before.
    { id: 'aura_patron', name: 'Patron Glow', kind: 'aura', price: 0, gate: 'premium', month: '2026-12', desc: 'A warm gold light. Thank you for backing Macrosaurus.' },
    { id: 'aura_rose', name: 'Rose Quartz', kind: 'aura', price: 0, gate: 'premium', month: '2027-01', desc: 'A soft pink shimmer, like light through crystal.' },
    { id: 'aura_tide', name: 'Tide Pool', kind: 'aura', price: 0, gate: 'premium', month: '2027-02', desc: 'Cool sea-green ripples around your buddy.' },
    { id: 'aura_solar', name: 'Solar Flare', kind: 'aura', price: 0, gate: 'premium', month: '2027-03', desc: 'Bright orange sun-fire, for the long spring days.' },
    { id: 'aura_violet', name: 'Violet Hour', kind: 'aura', price: 0, gate: 'premium', month: '2027-04', desc: 'The purple of the sky just after sunset.' },
    { id: 'aura_glacier', name: 'Glacier', kind: 'aura', price: 0, gate: 'premium', month: '2027-05', desc: 'Pale ice-white, crisp and still.' },
  ];
  // The two slots that always have something in them, so a fight is never unpainted.
  var COSMETIC_DEFAULT = { arena: 'arena_pit', flourish: 'flourish_roar' };
  var COSMETIC_BY_ID = {}; COSMETICS.forEach(function (c) { COSMETIC_BY_ID[c.id] = c; });
  function cosmeticsOfKind(kind) { return COSMETICS.filter(function (c) { return c.kind === kind; }); }
  function shopPrice(id) { return COSMETIC_BY_ID[id] ? COSMETIC_BY_ID[id].price : null; }
  function canAfford(ledger, id) { var p = shopPrice(id); return p != null && amberBalance(ledger) >= p; }
  // Has this item's gate been earned? `st` is { prestige, belt, founder }. An ungated item is always
  // met. A gated item is still SHOWN in the shop (that is the point of a tier: you can see it), it
  // just cannot be bought, so this only ever decides the button.
  function gateMet(gate, st) {
    if (!gate) return true;
    var s = st || {};
    if (gate === 'prestige1') return (s.prestige || 0) >= 1;
    if (gate === 'prestige2') return (s.prestige || 0) >= 2;
    if (gate === 'belt') return !!s.belt;
    if (gate === 'founder') return !!s.founder;
    if (gate === 'premium') return !!s.premium;
    return true;
  }
  var GATE_LABEL = { prestige1: 'Prestige 1', prestige2: 'Prestige 2', belt: 'Champion Belt', founder: 'Founding member', premium: 'Premium' };
  // The Patron auras released by `monthKey` ('YYYY-MM'), newest first, and the next one to come.
  function patronItems(monthKey) {
    var all = COSMETICS.filter(function (c) { return c.gate === 'premium' && c.month; });
    var out = all.filter(function (c) { return c.month <= monthKey; }).sort(function (a, b) { return a.month < b.month ? 1 : -1; });
    var next = all.filter(function (c) { return c.month > monthKey; }).sort(function (a, b) { return a.month < b.month ? -1 : 1; })[0] || null;
    return { released: out, next: next };
  }

  /* ---- HABITAT UPGRADES: the sink that does not run out ----
     Not a slot. Each is bought once and changes the terrarium for good, so nothing here is ever
     swapped out or made redundant by the next purchase. Priced as savings goals: at ~30 Amber a day
     the top of this list is a fortnight of good days, which is the point. This is what someone is
     still working towards in month six, when every worn slot is filled. */
  var HABITAT = [
    { id: 'hab_wide', name: 'Wider view', price: 400, desc: 'The terrarium grows wider, showing more of the scene.' },
    { id: 'hab_sky', name: 'Living sky', price: 450, desc: 'The sky follows the real time of day, dawn through night.' },
    { id: 'hab_prop2', name: 'Second prop', price: 500, desc: 'A second prop slot, so the floor can be dressed properly.' },
    { id: 'hab_weather', name: 'Weather', price: 600, desc: 'Rain, snow and heat haze drift through with the season.' },
    { id: 'hab_visitors', name: 'Visitors', price: 800, desc: 'Now and then another dino wanders through and leaves again.' },
    { id: 'hab_deep', name: 'The deep tank', price: 1000, desc: 'A second level to the terrarium, with water below the ground.' },
  ];
  var HABITAT_BY_ID = {}; HABITAT.forEach(function (h) { HABITAT_BY_ID[h.id] = h; });
  function hasHabitat(owned, id) { return (owned || []).indexOf(id) >= 0; }
  // How a habitat upgrade reads on the shelf: owned, affordable now, or a number of days away at the
  // rate this user actually earns. "About 5 days to go" is a goal; "800 Amber" is a wall.
  function habitatProgress(owned, id, balance, perDay) {
    var h = HABITAT_BY_ID[id];
    if (!h) return null;
    if (hasHabitat(owned, id)) return { owned: true, pct: 1, label: 'Bought, kept for good' };
    var bal = Math.max(0, balance || 0);
    var pct = Math.max(0, Math.min(1, bal / h.price));
    if (bal >= h.price) return { owned: false, pct: 1, label: 'Affordable now' };
    var rate = perDay > 0 ? perDay : 30;
    var days = Math.max(1, Math.ceil((h.price - bal) / rate));
    return { owned: false, pct: pct, label: bal + ' of ' + h.price + ' · about ' + days + ' day' + (days === 1 ? '' : 's') };
  }

  /* ---- THE WEEKLY STALL ----
     Six tabs at 390px runs to 8px type and leaves the rotation nowhere to live, so the shop leads
     with a stall that changes every Monday and collapses the rest into named shelves. Nothing ever
     LEAVES the catalogue, it only leaves the stall, which is scarcity without taking anything away.
     Deterministic per (user, week): the same week always offers the same stall, so it cannot
     reshuffle under someone who is saving up for something they can see. */
  var STALL_SIZE = 7;
  function weeklyStall(salt, weekKey, ownedIds) {
    var owned = {}; (ownedIds || []).forEach(function (id) { owned[id] = 1; });
    // Free defaults and things already bought have no business on a stall.
    var pool = COSMETICS.filter(function (c) { return c.price > 0 && !owned[c.id]; })
      .concat(HABITAT.filter(function (h) { return !owned[h.id]; })
        .map(function (h) { return { id: h.id, name: h.name, kind: 'habitat', price: h.price, desc: h.desc }; }));
    // A stable shuffle: sort by a per-item hash of the week, which is a rotation nobody can predict
    // but everyone on the same week sees the same shape of.
    pool.sort(function (a, b) { return seedFor(salt || '', weekKey + '#' + a.id) - seedFor(salt || '', weekKey + '#' + b.id); });
    return pool.slice(0, STALL_SIZE);
  }
  // Monday-based week key, matching the app's other weekly surfaces.
  function shopWeekKey(todayISO) {
    var d = new Date(todayISO + 'T00:00:00');
    var dow = (d.getDay() + 6) % 7;              // 0 = Monday
    return shiftISO(todayISO, -dow);
  }
  function stallDaysLeft(todayISO) {
    var dow = (new Date(todayISO + 'T00:00:00').getDay() + 6) % 7;
    return 7 - dow;
  }
  // What the buddy is actually wearing, per slot: { aura, scene, prop }, each an id or null.
  // `owned` is db.buddy.cosmetics, `equipped` is db.buddy.equipped (a slot -> id map).
  //   - A slot PRESENT in `equipped` is an explicit choice: the id if it is genuinely owned and of
  //     that kind, else null (this is also how "take it off" is stored, as an explicit null).
  //   - A slot ABSENT from `equipped` falls back to the last owned item of that kind, which is what
  //     the old own-it-and-it-is-worn behaviour did. That keeps accounts that predate the equipped
  //     map (aura buyers) looking exactly as they did before, with no migration.
  function equippedFor(owned, equipped) {
    var ownedSet = {}; (owned || []).forEach(function (id) { if (id != null) ownedSet[id] = 1; });
    var fallback = {};
    (owned || []).forEach(function (id) { var c = COSMETIC_BY_ID[id]; if (c) fallback[c.kind] = id; });
    var out = {};
    COSMETIC_KINDS.forEach(function (kind) {
      if (equipped && Object.prototype.hasOwnProperty.call(equipped, kind)) {
        var pick = equipped[kind];
        var c = pick ? COSMETIC_BY_ID[pick] : null;
        out[kind] = (c && c.kind === kind && ownedSet[pick]) ? pick : null;
      } else {
        out[kind] = fallback[kind] || null;
      }
    });
    return out;
  }

  // ---- Buddy attentiveness: streak-save, weekly recap, goal milestones ----
  // These are the pure decisions behind the buddy's proactive lines; the UI (app.jsx) gathers the
  // inputs and writes the prose, so the maths stays framework-free and unit-tested.

  // A streak is worth protecting when there's a run going, today has no activity yet (a food log OR a
  // weigh-in both count), and the day is running out. Callers pass activeToday and the current hour.
  function streakAtRisk(streak, activeToday, hour, eveningHour) {
    var h = (hour == null) ? 0 : hour;
    return (streak || 0) >= 2 && !activeToday && h >= (eveningHour || 18);
  }

  // ---- Training: what the buddy is entitled to say about lifting ----
  // Same division of labour as every line above: this decides WHETHER to speak and WHICH thing to
  // say, and app.jsx writes the words. Fed by Training.trainingSummary, so the buddy can never
  // contradict the Train tab.
  //
  // The bar for speaking is set deliberately high. Somebody running a block already has a tab that
  // tells them what is next, and a companion repeating it every morning is exactly the "streak
  // anxiety" failure the gamification research warns about (see TRAINING_UI_REVIEW). So the buddy
  // speaks when something CHANGED - a session went in, a week closed, a block finished - or when
  // enough time has passed that saying nothing would be the odder choice. On a day where training
  // is simply ticking along, it stays quiet and lets the food lines have the slot.
  var TRAIN_LAPSE_DAYS = 10;   // long enough that it reads as concern rather than nagging
  var TRAIN_DUE_DAYS = 2;      // a rest day is a rest day; two of them is worth a gentle word
  function trainingAsk(summary, hour) {
    var s = summary;
    if (!s || !s.everTrained) return null;           // never lifted: Train is not the buddy's business yet
    var h = (hour == null) ? 12 : hour;
    var b = s.block;
    // 1. It happened today. The warmest thing available and the only one tied to an event, so it
    //    outranks everything, and it carries no CTA because the work is already done.
    if (s.trainedToday) {
      var weekDone = !!(b && b.sessionsThisWeek > 0 && b.doneThisWeek >= b.sessionsThisWeek);
      return { kind: weekDone ? 'week_done' : 'trained_today', sessionsLast7: s.sessionsLast7,
        week: b ? b.week : null, weeks: b ? b.weeks : null };
    }
    // 2. A finished block is an unclaimed payoff sitting in the app, not a nudge to do more.
    if (b && b.finished) return { kind: 'block_finished', name: b.name };
    // 3. Gone quiet. No number of missed sessions, no percentage: just how long it has been.
    if (s.daysSinceSession != null && s.daysSinceSession >= TRAIN_LAPSE_DAYS) {
      return { kind: 'lapsed', days: s.daysSinceSession };
    }
    // 4. A session is waiting and a couple of days have passed. Evening only: telling somebody at
    //    8am what they should do after work is guessing at a day that has not happened yet.
    if (b && b.nextSession && !b.deloadWeek && h >= 16
      && s.daysSinceSession != null && s.daysSinceSession >= TRAIN_DUE_DAYS) {
      return { kind: 'session_due', session: b.nextSession, days: s.daysSinceSession,
        done: b.doneThisWeek, of: b.sessionsThisWeek };
    }
    // 5. A lift that has not moved in a month. Genuinely useful, rare, and the fix lives in the app.
    if (b && (s.stalledLifts || []).length) return { kind: 'stalled', lift: s.stalledLifts[0] };
    return null;
  }

  // What the buddy leads with when a session is signed off. Finishing a session used to produce a
  // toast reading "14 sets logged. Good work." and drop you back on the Train tab, which is a
  // remarkably flat ending for the hardest hour of somebody's day.
  //
  // Every branch is tied to something that actually happened, and the ladder is ordered by RARITY,
  // not by how good it sounds: a finished block lands every five weeks or so, a record every few
  // sessions, an ordinary Tuesday every Tuesday. A companion that treats all three the same way
  // teaches you to ignore it. Returns null for a session with nothing ticked, because there is
  // nothing to congratulate and pretending otherwise is exactly the participation-badge failure.
  var BIG_SESSION_RATIO = 1.15;   // 15% over the recent average before it is worth remarking on
  function sessionPraise(facts) {
    var f = facts || {};
    var sets = +f.sets || 0;
    if (sets <= 0) return null;
    if (f.first) return { kind: 'first', sets: sets };
    if (f.blockFinished) return { kind: 'block_done' };
    if ((+f.prs || 0) > 0) return { kind: 'pr', prs: +f.prs };
    if ((+f.weekOf || 0) > 0 && (+f.weekDone || 0) >= f.weekOf) return { kind: 'week_done', weekOf: +f.weekOf };
    var avg = +f.avgTonnageKg || 0, ton = +f.tonnageKg || 0;
    if (avg > 0 && sets >= 8 && ton >= avg * BIG_SESSION_RATIO) {
      return { kind: 'big', pct: Math.round((ton / avg - 1) * 100) };
    }
    // A short session is still a session, and it is the one most likely to be quietly written off as
    // not counting. It gets its own warm line rather than the generic one.
    if (sets <= 5) return { kind: 'short', sets: sets };
    return { kind: 'solid', sets: sets, sessionsLast7: +f.sessionsLast7 || 0 };
  }

  // ---- Weigh-in cadence: WHEN the buddy should ask for a weight ----
  // Weighing is the one thing the plan cannot be tuned without, and the honest reading is the one
  // taken first thing, before food or drink. So the buddy asks in the morning rather than leaving
  // people to find the scale log themselves: every day for a most-days weigher, and only on their
  // chosen day for a once-a-week one. Pure (the caller passes the date and hour) so both the app's
  // priority ladder and the push sender can share one definition of "due".
  var WEIGH_MORNING_END = 12;   // "first thing" runs until midday, local
  var WEIGH_STALE_DAYS = 2;     // a daily weigher who missed the morning is only chased after a gap
  var WEIGH_WEEKLY_GRACE = 8;   // a weekly weigher who missed their day gets asked again after this

  function weekdayOf(iso) { return new Date(iso + 'T00:00:00').getDay(); }

  // Should the buddy ask for a weight right now? Returns null (say nothing) or a small decision:
  //   kind 'daily'  - the morning ask for a most-days weigher
  //   kind 'weekly' - it is the weigh day a once-a-week weigher picked
  //   kind 'missed' - overdue whatever the cadence, so ask whenever they next open the app
  // opts: { cadence, weighDay, today, hour, weighedToday, lastWeighISO }. An unset cadence reads as
  // 'daily' (the recommended default) so a legacy account still gets asked.
  function weighDue(opts) {
    var o = opts || {};
    if (o.weighedToday) return null;
    var hour = o.hour == null ? 9 : o.hour;
    var morning = hour < WEIGH_MORNING_END;
    var since = o.lastWeighISO ? daysBetween(o.lastWeighISO, o.today) : null;
    if (o.cadence === 'single') {
      var day = o.weighDay == null ? null : +o.weighDay;
      if (day != null && weekdayOf(o.today) === day) return { kind: 'weekly', morning: morning, day: day };
      // Off-day silence is the whole point of the weekly cadence, so only an overdue gap breaks it.
      if (since == null || since >= WEIGH_WEEKLY_GRACE) return { kind: 'missed', morning: morning, day: day };
      return null;
    }
    if (morning) return { kind: 'daily', morning: true, day: null };
    // Past midday the daily ask has had its moment: chase only once a real gap has opened up, so an
    // afternoon open the day after a weigh-in stays quiet.
    if (since == null || since >= WEIGH_STALE_DAYS) return { kind: 'missed', morning: false, day: null };
    return null;
  }

  // Aggregate a 7-day window for the weekly recap. `days` is an array of
  // { logged, kcal, protein, proteinTarget }; `weight` is { startKg, endKg } for the week's trend, or
  // null. Returns plain numbers only, so the caller owns all wording and unit formatting.
  function weeklyRecap(days, weight) {
    days = days || [];
    var loggedDays = days.filter(function (d) { return d && d.logged; });
    var kcals = loggedDays.map(function (d) { return +d.kcal || 0; }).filter(function (k) { return k > 0; });
    var avgKcal = kcals.length ? Math.round(kcals.reduce(function (a, b) { return a + b; }, 0) / kcals.length) : 0;
    // Protein counts as "hit" when it lands within 10% of that day's target (and a target existed).
    var proteinDaysHit = loggedDays.filter(function (d) { return d.proteinTarget > 0 && (+d.protein || 0) >= d.proteinTarget * 0.9; }).length;
    var tgts = loggedDays.map(function (d) { return +d.proteinTarget || 0; }).filter(function (t) { return t > 0; });
    var proteinTarget = tgts.length ? Math.round(tgts.reduce(function (a, b) { return a + b; }, 0) / tgts.length) : 0;
    var trendDeltaKg = (weight && weight.startKg != null && weight.endKg != null) ? Math.round((weight.endKg - weight.startKg) * 10) / 10 : null;
    return { daysLogged: loggedDays.length, totalDays: days.length, avgKcal: avgKcal, proteinDaysHit: proteinDaysHit, proteinTarget: proteinTarget, trendDeltaKg: trendDeltaKg };
  }

  // PERSONAL BESTS, the food-side answer to Train's personal records (see Training.prKind). Streaks
  // and Amber reward turning up; nothing rewarded getting BETTER at eating, which is the thing people
  // can actually explain in one sentence ("six protein days, my best yet") in a way a currency
  // balance never is. Takes finished weeks, newest or oldest first, and returns the high-water mark
  // for each measure with the week it was set.
  //
  // Ties keep the EARLIER week: a best is not beaten by equalling it, so re-hitting 6/7 does not
  // re-fire the celebration every week.
  var BEST_KEYS = ['loggedDays', 'proteinDays', 'fibreDays', 'perfectDays'];
  function personalBests(weeks) {
    var out = {};
    BEST_KEYS.forEach(function (k) { out[k] = { value: 0, weekKey: null }; });
    (weeks || []).forEach(function (w) {
      if (!w) return;
      BEST_KEYS.forEach(function (k) {
        var v = +w[k] || 0;
        if (v > out[k].value) out[k] = { value: v, weekKey: w.weekKey || null };
      });
    });
    return out;
  }
  // Which measures the current week has BEATEN (strictly) against bests built from the weeks before
  // it. Returns [{ key, value, was }], so the caller can celebrate the moment it happens and say
  // what the old number was.
  function bestsBeaten(bests, current) {
    if (!current) return [];
    var out = [];
    BEST_KEYS.forEach(function (k) {
      var was = ((bests || {})[k] || {}).value || 0;
      var v = +current[k] || 0;
      if (v > was) out.push({ key: k, value: v, was: was });
    });
    return out;
  }

  // The next uncelebrated goal milestone, or null. Fires the biggest whole-kg step of net progress not
  // yet shown, plus a one-off "reached" when the trend meets the goal. `celebrated` is the keys already
  // shown; coveredKeys lets the caller mark everything up to here at once, so a big jump (e.g. a first
  // weigh-in already 3kg down) pops once rather than queueing a backlog.
  function goalMilestone(opts) {
    opts = opts || {};
    var goalType = opts.goalType, startKg = opts.startKg, currentKg = opts.currentKg, goalKg = opts.goalKg;
    var celebrated = opts.celebrated || [];
    if (goalType !== 'cut' && goalType !== 'gain') return null;
    if (startKg == null || currentKg == null) return null;
    var seen = {}; celebrated.forEach(function (k) { seen[k] = true; });
    var progress = goalType === 'cut' ? (startKg - currentKg) : (currentKg - startKg);
    var m = Math.floor(progress + 1e-9);
    var reached = goalKg != null && (goalType === 'cut' ? currentKg <= goalKg + 0.05 : currentKg >= goalKg - 0.05);
    if (reached && !seen.goal) {
      // Reaching the goal also sweeps up every interim kg milestone, so none backlog and pop afterwards.
      var all = ['goal'];
      for (var j = 1; j <= m; j++) all.push('m' + j);
      return { key: 'goal', kind: 'reached', kg: null, coveredKeys: all };
    }
    if (m >= 1) {
      var key = 'm' + m;
      if (!seen[key]) {
        var covered = [];
        for (var i = 1; i <= m; i++) covered.push('m' + i);
        return { key: key, kind: 'progress', kg: m, coveredKeys: covered };
      }
    }
    return null;
  }

  // Weekly rate of change from a series of { date, kg } trend points (already smoothed upstream). Uses
  // the span from the earliest to latest point, requiring at least a week between them so a single noisy
  // day can't swing it. Returns kg/week (negative = losing), or null when there isn't enough spread.
  function trendRatePerWeek(points) {
    var pts = (points || []).filter(function (p) { return p && p.kg != null; }).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    if (pts.length < 2) return null;
    var first = pts[0], last = pts[pts.length - 1];
    var days = daysBetween(first.date, last.date);
    if (days < 7) return null;
    return (last.kg - first.kg) / (days / 7);
  }

  // Weeks to the goal at the current pace, or null when a projection wouldn't be honest: no goal or rate,
  // a near-flat or wrong-direction rate, or already there (that's a milestone, not a projection). Capped
  // so a crawling pace doesn't promise an absurd horizon.
  function goalETA(opts) {
    opts = opts || {};
    var goalType = opts.goalType, currentKg = opts.currentKg, goalKg = opts.goalKg, rate = opts.ratePerWeek;
    if ((goalType !== 'cut' && goalType !== 'gain') || currentKg == null || goalKg == null || rate == null) return null;
    var remaining = goalType === 'cut' ? currentKg - goalKg : goalKg - currentKg;
    if (remaining <= 0.1) return null;                 // essentially there already
    var speed = goalType === 'cut' ? -rate : rate;     // progress per week in the goal's direction
    if (speed < 0.05) return null;                     // flat or heading the wrong way: no honest ETA
    var weeks = Math.max(1, Math.ceil(remaining / speed));
    if (weeks > 104) return null;                      // beyond ~2 years, don't put a scary number on it
    return { weeks: weeks, remainingKg: Math.round(remaining * 10) / 10 };
  }

  /* ---------- what the buddy is doing ----------
     One place decides which animation plays. It used to be four: a DAY_FLOURISH table in the
     terrarium, buddyStageSprite for the egg, the fight's own switch and the avatar's default, each
     with its own idea of what to do when a strip was missing. Splitting the DECISION (here, pure and
     tested) from the RESOLUTION (the component, which knows what art the chosen species actually
     has) means a new animation is a line in a table rather than a change in four components.

     `rest` is what plays continuously; `flourish` is the occasional one-shot the terrarium breaks
     the rest with. A resting animation that IS the situation (asleep, stuffed) suppresses the
     flourish - a buddy on its back should stay on its back, not periodically jog on the spot. */
  var DAY_FLOURISH = {
    hungry: 'scan',    // nothing logged: it is looking for food. The ask, without a word.
    open: 'move',      // part-fed, loop still open: alive, unbothered, not nagging.
    done: 'cheer',     // the day's loop closed: the reaction to what you just did.
    back: 'dash',      // first day back after a lapse: glad to see you.
    full: null,        // over on calories: the `coma` rest below already says it.
  };
  // Every animation degrades to something that exists, so a missing strip never stalls a rotation
  // waiting for an onEnd that cannot fire. Walked until a strip is present; 'idle' always is.
  var ANIM_FALLBACK = {
    cheer: 'jump', eat: 'move', carry: 'move', wake: 'idle', sleep: 'idle', coma: 'idle',
    sad: 'idle', talk: 'idle', blink: 'idle', nod: 'idle', shake: 'idle', tilt: 'idle',
    point: 'idle', wave: 'idle', yawn: 'idle', dash: 'move', move: 'idle', scan: 'idle', jump: 'idle',
  };
  // The chain a requested animation degrades along, ending at 'idle'. Cycle-safe.
  function animChain(anim) {
    var out = [], seen = {}, cur = anim || 'idle';
    while (cur && !seen[cur]) { seen[cur] = 1; out.push(cur); cur = ANIM_FALLBACK[cur]; }
    if (out.indexOf('idle') === -1) out.push('idle');
    return out;
  }
  /* NIGHT is not the same thing as `asleep`. `asleep` is the LAPSE state from buddyView: the buddy
     naps at its best-ever stage after a broken streak and wakes after WAKE_DAYS, and the copy that
     goes with it says so ("I wake up when there is something to eat"). Night is just the hour on the
     clock, carries no judgement, and must never reach buddyMood or the coach line - a buddy that
     told you at 10pm on a perfect day that you had lapsed would be lying. Only the animation
     changes. */
  var NIGHT_FROM = 22, NIGHT_TO = 6;
  function isNight(hour) {
    var h = typeof hour === 'number' ? hour : new Date().getHours();
    return h >= NIGHT_FROM || h < NIGHT_TO;
  }
  /* st: { asleep, night, sad, stuffed, speaking, asking, pointing, dayState, reaction }.
     Returns the resting animation, the flourish to break it with, the micro-idle, and whether the
     buddy should hold still.

     The FLOURISH slot is where the buddy responds to what is on screen next to it. An unanswered
     question gets `tilt` and a message with a button gets `point`, both ahead of the ambient
     day-state flourish, because a buddy that tilts its head at you while its own question sits
     unanswered underneath it is doing something a caption cannot: it is waiting for you.

     MICRO is a separate, faster channel for `blink` alone. The pose is only an eye closing, which is
     too small to spend a 7-15s flourish slot on and too frequent to share one. Design built the hold
     into the frame order (five open frames, one shut), so it plays as a one-shot and lands as a
     single blink rather than a flutter. Only ever over a plain idle: a sleeping buddy has its eye
     shut already, and blinking through a chomp would fight the animation that matters. */
  function buddyAnim(st) {
    st = st || {};
    var out = function (rest, opts) {
      opts = opts || {};
      return { rest: rest, flourish: opts.flourish || null, micro: opts.micro || null,
        still: !!opts.still, once: !!opts.once };
    };
    // A reaction outranks the night on purpose: log a late dinner and the buddy gets up, eats it and
    // settles back. The one moment the eat animation exists for is not one to sleep through.
    if (st.reaction) return out(st.reaction, { once: true });
    if (st.asleep || st.night) return out('sleep', { still: true });
    // Paused or genuinely lapsed. Deliberately NOT "you had a bad day": see design-plans/17.
    if (st.sad) return out('sad', { still: true });
    if (st.stuffed) return out('coma', { still: true });
    // Speaking is a rest, not a one-shot: the jaw moves for as long as the line is fresh.
    if (st.speaking) return out('talk');
    var fl = st.asking ? 'tilt' : st.pointing ? 'point' : (DAY_FLOURISH[st.dayState || 'open'] || null);
    return out('idle', { flourish: fl, micro: 'blink' });
  }

  /* THE APP-BAR BUDDY. When the buddy is not standing in Today's valley it lives in the 44px lane of
     the app bar, and what it does there is decided here, in one tested place, like buddyAnim.
     st: { egg, away, night, resting, reaction }. Returns { mode, anim, motion, prop }:
       motion is pace | hold | trot | pacer | none, prop is the little extra drawn with it.
     Priority, highest first: an egg only wobbles, a buddy that is out foraging is not there to do
     anything (footprints), then the one-shot reactions (cheer, the delivery run for a logged meal, a
     wave), then the Train rest timer, then bedtime, then the patrol. The morning wave and the
     rest-over wave arrive as `wave` reactions, so they queue behind a cheer instead of cutting it. */
  function barAnim(st) {
    st = st || {};
    var out = function (mode, anim, motion, prop) { return { mode: mode, anim: anim, motion: motion, prop: prop || null }; };
    if (st.egg) return out('egg', 'move', 'pace');
    if (st.away) return out('away', null, 'none', 'footprints');
    if (st.reaction === 'cheer') return out('cheer', 'cheer', 'hold', 'sparks');
    if (st.reaction === 'eat' || st.reaction === 'carry') return out('delivery', 'carry', 'trot');
    if (st.reaction === 'wave') return out('wave', 'wave', 'hold');
    if (st.resting) return out('pacer', 'move', 'pacer', 'track');
    if (st.night) return out('bedtime', 'sleep', 'none', 'z');
    return out('patrol', 'move', 'pace');
  }
  /* The random beat the patrol may take on reaching an end of the lane. Pure: the caller supplies the
     dice (r in [0,1)) and the facts. The beetle chase is a rare treat, at most once a session and never
     in the first minute; a sniff is about one turn in three, only on the left (date) end. */
  var BAR_CHASE_AFTER_MS = 60000;
  function barBeat(r, st) {
    st = st || {};
    if (!st.chased && (st.sessionMs || 0) >= BAR_CHASE_AFTER_MS && st.atLeft && r < 0.12) return 'chase';
    if (st.atLeft && r >= 0.12 && r < 0.46) return 'sniff';
    return null;
  }

  var Game = {
    shiftISO: shiftISO,
    daysBetween: daysBetween,
    hash: hash,
    seedFor: seedFor,
    makeSalt: makeSalt,
    computeStreak: computeStreak,
    freezeReady: freezeReady,
    STAGE_MINS: STAGE_MINS,
    WAKE_DAYS: WAKE_DAYS,
    stageIndex: stageIndex,
    buddyView: buddyView,
    GROWTH_MINS: GROWTH_MINS,
    growthIndex: growthIndex,
    growthView: growthView,
    WATER_NAMES: WATER_NAMES,
    waterLevel: waterLevel,
    greenLevel: greenLevel,
    valleyState: valleyState,
    valleyNotes: valleyNotes,
    OUTFIT_DAYS: OUTFIT_DAYS,
    outfitsFor: outfitsFor,
    FREE_AI_MONTHLY: FREE_AI_MONTHLY,
    aiReadsLeft: aiReadsLeft,
    stageUp: stageUp,
    BOND_WINDOW: BOND_WINDOW,
    dayBondPoints: dayBondPoints,
    buddyBond: buddyBond,
    buddyMood: buddyMood,
    buddyNeeds: buddyNeeds,
    buddyEvoStage: buddyEvoStage,
    dayNightAffinity: dayNightAffinity,
    buddyCraving: buddyCraving,
    trainingAsk: trainingAsk,
    sessionPraise: sessionPraise,
    TRAIN_LAPSE_DAYS: TRAIN_LAPSE_DAYS,
    TRAIN_DUE_DAYS: TRAIN_DUE_DAYS,
    FIGHT_TYPES: FIGHT_TYPES,
    TYPE_MACRO: TYPE_MACRO,
    typeForBiome: typeForBiome,
    typeForName: typeForName,
    typeMult: typeMult,
    bossWeakness: bossWeakness,
    weeklyLoadout: weeklyLoadout,
    fightAtkMult: fightAtkMult,
    stanceMult: stanceMult,
    SPECIAL_ATK: SPECIAL_ATK,
    EXPEDITION_POOL: EXPEDITION_POOL,
    EXPEDITION_GOAL: EXPEDITION_GOAL,
    monthlyFeatured: monthlyFeatured,
    expeditionState: expeditionState,
    BADGE_TIERS: BADGE_TIERS,
    badgeTier: badgeTier,
    CHECKIN_POOL: CHECKIN_POOL,
    checkinCatch: checkinCatch,
    fightGate: fightGate,
    checkinChainLen: checkinChainLen,
    checkinInRange: checkinInRange,
    monthlyLogCount: monthlyLogCount,
    BREAKTHROUGH_GOAL: BREAKTHROUGH_GOAL,
    breakthroughState: breakthroughState,
    breakthroughCatch: breakthroughCatch,
    EGG_TIERS: EGG_TIERS,
    eggProgress: eggProgress,
    nextEggTier: nextEggTier,
    eggHatch: eggHatch,
    SLEEP_RECOMMENDED_FULL: SLEEP_RECOMMENDED_FULL,
    SLEEP_RECOMMENDED_MIN: SLEEP_RECOMMENDED_MIN,
    SLEEP_RECOMMENDED_MAX: SLEEP_RECOMMENDED_MAX,
    SLEEP_DURATION_FLOOR: SLEEP_DURATION_FLOOR,
    SLEEP_OVERSLEEP_FLOOR: SLEEP_OVERSLEEP_FLOOR,
    SLEEP_STYLES: SLEEP_STYLES,
    SLEEP_POOL: SLEEP_POOL,
    sleepScore: sleepScore,
    sleepScoreParts: sleepScoreParts,
    sleepBand: sleepBand,
    sleepStyleFor: sleepStyleFor,
    sleepCatch: sleepCatch,
    READY_WEIGHTS: READY_WEIGHTS,
    READY_BAND: READY_BAND,
    readinessScore: readinessScore,
    readinessParts: readinessParts,
    readinessBand: readinessBand,
    readinessBuff: readinessBuff,
    PRIMED_POOL: PRIMED_POOL,
    primedCatch: primedCatch,
    dailyHunt: dailyHunt,
    dailyReady: dailyReady,
    dailyStreakNext: dailyStreakNext,
    AMBER_REWARDS: AMBER_REWARDS,
    amberDailyReward: amberDailyReward,
    amberBalance: amberBalance,
    FORAGE_MS: FORAGE_MS,
    forageView: forageView,
    forageStart: forageStart,
    COSMETICS: COSMETICS,
    COSMETIC_BY_ID: COSMETIC_BY_ID,
    COSMETIC_KINDS: COSMETIC_KINDS,
    cosmeticsOfKind: cosmeticsOfKind,
    COSMETIC_KIND_META: COSMETIC_KIND_META,
    COSMETIC_DEFAULT: COSMETIC_DEFAULT,
    COSMETIC_BY_ID: COSMETIC_BY_ID,
    gateMet: gateMet,
    GATE_LABEL: GATE_LABEL,
    patronItems: patronItems,
    HABITAT: HABITAT,
    HABITAT_BY_ID: HABITAT_BY_ID,
    hasHabitat: hasHabitat,
    habitatProgress: habitatProgress,
    weeklyStall: weeklyStall,
    shopWeekKey: shopWeekKey,
    stallDaysLeft: stallDaysLeft,
    STALL_SIZE: STALL_SIZE,
    MACRO_TYPE: MACRO_TYPE,
    MACRO_ORDER: MACRO_ORDER,
    weakestMacro: weakestMacro,
    macroHitCounts: macroHitCounts,
    bossPlan: bossPlan,
    bossDaysLeft: bossDaysLeft,
    WEAKNESS_DAYS: WEAKNESS_DAYS,
    WEAKNESS_WEEK: WEAKNESS_WEEK,
    CHARGE_META: CHARGE_META,
    chargesToday: chargesToday,
    equippedFor: equippedFor,
    shopPrice: shopPrice,
    canAfford: canAfford,
    streakAtRisk: streakAtRisk,
    WEIGH_MORNING_END: WEIGH_MORNING_END,
    WEIGH_STALE_DAYS: WEIGH_STALE_DAYS,
    WEIGH_WEEKLY_GRACE: WEIGH_WEEKLY_GRACE,
    weighDue: weighDue,
    weeklyRecap: weeklyRecap,
    oneThing: oneThing,
    IDLE_LINES: IDLE_LINES,
    idleLine: idleLine,
    VOICE_SIGNOFFS: VOICE_SIGNOFFS,
    VOICE_TONES: VOICE_TONES,
    buddySignoff: buddySignoff,
    COMEBACK_MIN_GAP: COMEBACK_MIN_GAP,
    COMEBACK_AMBER: COMEBACK_AMBER,
    comeback: comeback,
    BEST_KEYS: BEST_KEYS,
    personalBests: personalBests,
    bestsBeaten: bestsBeaten,
    goalMilestone: goalMilestone,
    trendRatePerWeek: trendRatePerWeek,
    goalETA: goalETA,
    DAY_FLOURISH: DAY_FLOURISH,
    NIGHT_FROM: NIGHT_FROM,
    NIGHT_TO: NIGHT_TO,
    isNight: isNight,
    ANIM_FALLBACK: ANIM_FALLBACK,
    buddyAnim: buddyAnim,
    barAnim: barAnim,
    barBeat: barBeat,
    BAR_CHASE_AFTER_MS: BAR_CHASE_AFTER_MS,
    animChain: animChain,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Game;
  root.Game = Game;
})(typeof window !== 'undefined' ? window : this);
