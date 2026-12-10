/*
 * insight.js  ·  what the buddy has noticed about your fortnight
 * ----------------------------------------------------------------------------
 * Everything else the buddy says is about TODAY: log a meal, 38g more protein, weigh in. Useful, but
 * a reminder is not an insight. An insight is a pattern across days that the person could not see by
 * glancing at one of them - weekends running 400 kcal over the week, breakfast being where the protein
 * goes missing, the scale not moving on a fortnight that was eaten exactly to plan.
 *
 * This file finds those patterns. It is pure (plain data in, plain data out) so it can be tested
 * without React, a network or a signed-in user, and so the same findings feed both voices:
 *
 *   - FREE: the top finding's own sentence is what the buddy says. Written here, deterministic.
 *   - PREMIUM: the digest and every finding go to the model (see buddyInsightAI in app.jsx), which
 *     picks the one that matters most and writes it up properly. The model is handed facts that were
 *     computed here, so it explains numbers rather than inventing them.
 *
 * Input shape (built by insightInput in app.jsx from the live db):
 *   days:    oldest first, one per calendar day in the window, each
 *            { date, dow (0=Mon..6=Sun), logged, kcal, kcalTarget, protein, proteinTarget,
 *              fibre, fibreTarget, trained, sleepScore|null, steps|null,
 *              meals: [{ name, kcal, protein }] }
 *   weights: oldest first, [{ date, kg }] (trend weight where there is one)
 *   goal:    { type: 'cut'|'gain'|'maintain', weeklyKg: signed planned rate or null }
 *   goalChange: the latest goal change in the last fortnight, or null:
 *            { date, fromKcal, toKcal, fromGoal }   (base targets either side of it)
 *   today:   ISO date the findings are for
 *
 * Concatenated ahead of app.jsx by build.mjs, and require()d directly by the tests.
 */
(function (root) {
  'use strict';

  var DOW = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  // The fewest logged days worth reading anything into. Below this a "pattern" is two meals.
  var MIN_LOGGED = 5;

  function avg(xs) { return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : null; }
  function r0(n) { return Math.round(n); }
  function r1(n) { return Math.round(n * 10) / 10; }
  function k(n) { return Math.round(n).toLocaleString('en-GB'); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  // A day is "real" when enough of it was logged to compare against a target. A single coffee at
  // 9am is a logged day but not an eaten one, and averaging it in would invent an under-eating story.
  function fullDay(d) { return d.logged && d.kcalTarget > 0 && d.kcal >= d.kcalTarget * 0.4; }

  /* The compact summary that goes to the model, and the numbers every finding below reads from. */
  function digest(input) {
    var days = (input && input.days) || [];
    var full = days.filter(fullDay);
    var weekend = full.filter(function (d) { return d.dow >= 5; });
    var weekday = full.filter(function (d) { return d.dow < 5; });
    var proteinDays = full.filter(function (d) { return d.proteinTarget > 0; });
    var hit = proteinDays.filter(function (d) { return d.protein >= d.proteinTarget * 0.95; });
    var fibreDays = full.filter(function (d) { return d.fibreTarget > 0; });
    var trained = full.filter(function (d) { return d.trained; });
    var rest = full.filter(function (d) { return !d.trained; });
    var w = (input && input.weights) || [];
    var rate = null;
    if (w.length >= 2) {
      var first = w[0], last = w[w.length - 1];
      var span = (Date.parse(last.date) - Date.parse(first.date)) / 864e5;
      if (span >= 6) rate = Math.round(((last.kg - first.kg) / span) * 7 * 100) / 100;   // kg per week, 2dp
    }
    return {
      window: days.length,
      daysLogged: days.filter(function (d) { return d.logged; }).length,
      fullDays: full.length,
      avgKcal: full.length ? r0(avg(full.map(function (d) { return d.kcal; }))) : null,
      avgKcalTarget: full.length ? r0(avg(full.map(function (d) { return d.kcalTarget; }))) : null,
      avgKcalWeekday: weekday.length ? r0(avg(weekday.map(function (d) { return d.kcal - d.kcalTarget; }))) : null,
      avgKcalWeekend: weekend.length ? r0(avg(weekend.map(function (d) { return d.kcal - d.kcalTarget; }))) : null,
      weekdayDays: weekday.length, weekendDays: weekend.length,
      proteinHit: hit.length, proteinDays: proteinDays.length,
      avgProtein: proteinDays.length ? r0(avg(proteinDays.map(function (d) { return d.protein; }))) : null,
      avgProteinTarget: proteinDays.length ? r0(avg(proteinDays.map(function (d) { return d.proteinTarget; }))) : null,
      avgFibre: fibreDays.length ? r0(avg(fibreDays.map(function (d) { return d.fibre; }))) : null,
      fibreTarget: fibreDays.length ? r0(avg(fibreDays.map(function (d) { return d.fibreTarget; }))) : null,
      trainedDays: trained.length,
      kcalTrained: trained.length ? r0(avg(trained.map(function (d) { return d.kcal - d.kcalTarget; }))) : null,
      kcalRest: rest.length ? r0(avg(rest.map(function (d) { return d.kcal - d.kcalTarget; }))) : null,
      proteinTrained: trained.length ? r0(avg(trained.map(function (d) { return d.protein; }))) : null,
      proteinRest: rest.length ? r0(avg(rest.map(function (d) { return d.protein; }))) : null,
      weighIns: w.length,
      trendKgPerWeek: rate,
      goalType: (input && input.goal && input.goal.type) || null,
      plannedKgPerWeek: input && input.goal && input.goal.weeklyKg != null ? input.goal.weeklyKg : null,
    };
  }

  /* ---- The findings. Each returns null or
       { key, score (0..1, how much it matters), tone ('nudge'|'good'), facts, text, action }.
     `action` is one of the buddy's existing act strings (log, cook, progress, train, checkin) or null,
     so a finding can only ever point somewhere the app already goes. */

  // Weekends running well above weekdays. The single most common reason a plan "is not working":
  // five careful days and two that quietly undo half of them.
  function weekendDrift(input, g) {
    if (g.weekendDays < 2 || g.weekdayDays < 3) return null;
    var gap = g.avgKcalWeekend - g.avgKcalWeekday;
    if (gap < 250 || g.avgKcalWeekend < 150) return null;
    var weekly = r0(gap * 2 / 10) * 10;
    return { key: 'weekend_drift', tone: 'nudge', score: Math.min(1, 0.45 + gap / 1200), action: 'progress',
      facts: { weekendOverTarget: g.avgKcalWeekend, weekdayVsTarget: g.avgKcalWeekday, gapPerDay: gap, weeklyEffect: weekly },
      text: 'Your weekends are running about ' + k(gap) + ' kcal a day higher than your weekdays. That is roughly '
        + k(weekly) + ' kcal a week, so a plan for Saturday is worth more than a tighter Tuesday.' };
  }

  // Protein missed on most days, and WHERE it goes missing: the meal carrying the least protein for
  // the calories it carries. Naming the meal is what turns "eat more protein" into something to do.
  function proteinGap(input, g) {
    if (g.proteinDays < MIN_LOGGED) return null;
    var rate = g.proteinHit / g.proteinDays;
    if (rate > 0.6) return null;
    var short = g.avgProteinTarget - g.avgProtein;
    if (short < 15) return null;
    var byMeal = {};
    (input.days || []).filter(fullDay).forEach(function (d) {
      (d.meals || []).forEach(function (m) {
        // Main meals only: snacks are light on protein by nature, and "add 30g to your snacks" is
        // advice about the wrong meal. A meal also has to carry a real share of the day.
        if (!m || !m.name || /snack|drink/i.test(m.name) || !(m.kcal >= d.kcal * 0.15)) return;
        var b = byMeal[m.name] || (byMeal[m.name] = { kcal: 0, protein: 0, n: 0 });
        b.kcal += m.kcal; b.protein += m.protein; b.n++;
      });
    });
    var weakest = null;
    Object.keys(byMeal).forEach(function (name) {
      var b = byMeal[name];
      if (b.n < 3) return;
      var density = b.protein / (b.kcal / 100);   // g protein per 100 kcal
      if (!weakest || density < weakest.density) weakest = { name: name, density: density, avgProtein: r0(b.protein / b.n) };
    });
    var where = weakest && weakest.density < 4.5
      ? ' ' + weakest.name + ' is usually the light one, averaging ' + weakest.avgProtein + 'g, so that is the easiest place to add 20 to 30g.'
      : ' Adding a protein source to each meal closes most of that.';
    return { key: 'protein_gap', tone: 'nudge', score: Math.min(1, 0.5 + (1 - rate) * 0.4), action: 'cook',
      facts: { hitDays: g.proteinHit, ofDays: g.proteinDays, avgProtein: g.avgProtein, avgTarget: g.avgProteinTarget, weakestMeal: weakest ? weakest.name : null, weakestMealProtein: weakest ? weakest.avgProtein : null },
      text: 'Protein landed on ' + g.proteinHit + ' of ' + plural(g.proteinDays, 'day') + ', about ' + short + 'g short on average.' + where };
  }

  // One weekday that keeps going unlogged. A gap with a shape is a routine problem, not a willpower one.
  function blindSpot(input) {
    var days = (input.days || []);
    if (days.length < 14) return null;
    var logged = days.filter(function (d) { return d.logged; }).length;
    if (logged < 8) return null;
    var missed = {};
    days.forEach(function (d) { if (!d.logged) missed[d.dow] = (missed[d.dow] || 0) + 1; });
    var dow = null;
    Object.keys(missed).forEach(function (x) { if (missed[x] >= 2 && (dow == null || missed[x] > missed[dow])) dow = +x; });
    if (dow == null) return null;
    return { key: 'blind_spot', tone: 'nudge', score: 0.5, action: 'log',
      facts: { day: DOW[dow], missedOf: 2 },
      text: DOW[dow] + 's keep going unlogged, both of the last two. Even a rough one counts: a guess I can see beats a blank I cannot.' };
  }

  // The scale against the plan. Read only from trend weight with a real span behind it, and only
  // when the eating was close to target, because otherwise the honest answer is the food, not the plan.
  function pace(input, g) {
    if (g.trendKgPerWeek == null || g.weighIns < 4 || g.fullDays < MIN_LOGGED) return null;
    var adherent = g.avgKcalTarget > 0 && Math.abs(g.avgKcal - g.avgKcalTarget) <= g.avgKcalTarget * 0.07;
    var r = g.trendKgPerWeek;
    if (g.goalType === 'cut' || g.goalType === 'lose') {
      if (r <= -1.0) return { key: 'pace_fast', tone: 'nudge', score: 0.75, action: 'checkin',
        facts: { trendKgPerWeek: r },
        text: 'Your trend is dropping about ' + Math.abs(r) + ' kg a week. That is quick enough to start costing muscle, so do not cut further, and keep protein high.' };
      if (r > -0.1 && adherent) return { key: 'pace_stall', tone: 'nudge', score: 0.7, action: 'checkin',
        facts: { trendKgPerWeek: r, avgKcal: g.avgKcal, avgTarget: g.avgKcalTarget },
        text: 'You have eaten close to target for ' + plural(g.fullDays, 'day') + ' and the trend has barely moved. That is exactly what the check-in is for: it re-reads your burn and adjusts.' };
      if (r <= -0.2 && r > -1.0) return { key: 'pace_good', tone: 'good', score: 0.35, action: null,
        facts: { trendKgPerWeek: r },
        text: 'Your trend is coming down about ' + Math.abs(r) + ' kg a week. That is a pace you can hold for months, which is the whole game.' };
    }
    if (g.goalType === 'gain') {
      if (r >= 0.5) return { key: 'pace_fast', tone: 'nudge', score: 0.65, action: 'checkin',
        facts: { trendKgPerWeek: r },
        text: 'Your trend is climbing about ' + r + ' kg a week, faster than muscle can be built. A little less surplus keeps more of it lean.' };
      if (r < 0.05 && adherent) return { key: 'pace_stall', tone: 'nudge', score: 0.6, action: 'checkin',
        facts: { trendKgPerWeek: r },
        text: 'You have hit your calories and the trend is flat. Your burn is higher than we thought, and the check-in will nudge you up.' };
    }
    return null;
  }

  // Fibre consistently under half. Cheap to fix, and the one most people never look at.
  function fibreLow(input, g) {
    if (g.avgFibre == null || g.fullDays < MIN_LOGGED || !g.fibreTarget) return null;
    if (g.avgFibre >= g.fibreTarget * 0.6) return null;
    return { key: 'fibre_low', tone: 'nudge', score: 0.4, action: 'cook',
      facts: { avgFibre: g.avgFibre, target: g.fibreTarget },
      text: 'Fibre has averaged ' + g.avgFibre + 'g against ' + g.fibreTarget + 'g. Oats, beans or an extra portion of veg a day would nearly double it, and it keeps you fuller on the same calories.' };
  }

  // Under-fuelling the days that need it most: training days eaten lower than rest days.
  function trainingFuel(input, g) {
    if (g.trainedDays < 3 || g.fullDays - g.trainedDays < 3) return null;
    var kGap = g.kcalRest - g.kcalTrained;
    var pGap = g.proteinRest - g.proteinTrained;
    if (kGap < 200 && pGap < 15) return null;
    return { key: 'training_fuel', tone: 'nudge', score: 0.55, action: 'train',
      facts: { kcalLowerOnTrainingDays: kGap, proteinLowerOnTrainingDays: pGap },
      text: 'You are eating ' + (kGap >= 200 ? 'about ' + k(kGap) + ' kcal' : 'about ' + pGap + 'g of protein') + ' less on training days than rest days. Flip that round and the sessions have something to build with.' };
  }

  // Poor nights followed by bigger days. Needs real sleep data; says nothing without it.
  function sleepAppetite(input) {
    var days = (input.days || []).filter(fullDay);
    var poor = days.filter(function (d) { return d.sleepScore != null && d.sleepScore < 60; });
    var good = days.filter(function (d) { return d.sleepScore != null && d.sleepScore >= 70; });
    if (poor.length < 2 || good.length < 3) return null;
    var gap = r0(avg(poor.map(function (d) { return d.kcal - d.kcalTarget; })) - avg(good.map(function (d) { return d.kcal - d.kcalTarget; })));
    if (gap < 200) return null;
    return { key: 'sleep_appetite', tone: 'nudge', score: 0.5, action: null,
      facts: { extraKcalAfterPoorSleep: gap, poorNights: poor.length },
      text: 'After a poor night you eat about ' + k(gap) + ' kcal more than after a good one. That is hunger hormones, not willpower, so plan a protein-heavy breakfast on rough mornings.' };
  }

  // The good news, when there is no bad news. A buddy that only ever finds problems is a nag.
  function consistency(input, g) {
    if (g.fullDays < 10) return null;
    var pr = g.proteinDays ? g.proteinHit / g.proteinDays : 0;
    if (pr < 0.8) return null;
    return { key: 'consistency', tone: 'good', score: 0.3, action: null,
      facts: { fullDays: g.fullDays, proteinHit: g.proteinHit, ofDays: g.proteinDays },
      text: plural(g.fullDays, 'full day') + ' logged in the last ' + g.window + ' and protein landed on ' + g.proteinHit + ' of them. That consistency is the thing most people never get to.' };
  }

  // Calories just went UP by a real step (off a cut to maintenance, or into a gain). The scale rises
  // over the first few mornings as muscle glycogen refills, each gram holding about 3 g of water
  // (Fernandez-Elias 2015; Kreitzman 1992), plus a little more food in the gut. That rise is the one
  // most likely to scare someone back into dieting, so it is said BEFORE it happens and kept up for a
  // fortnight, the time the check-ins treat it as water too (Engine.matchedIntake). Fat cannot do
  // this: a kilo of it needs roughly 7,700 kcal more than you burn, and maintenance is zero over.
  var REFILL_DAYS = 14, REFILL_MIN_KCAL = 200;
  function refill(input) {
    var gc = input && input.goalChange;
    if (!gc || !gc.date || !input.today) return null;
    var up = r0((+gc.toKcal || 0) - (+gc.fromKcal || 0));
    if (up < REFILL_MIN_KCAL) return null;
    var since = (Date.parse(input.today) - Date.parse(gc.date)) / 864e5;
    if (since < 0 || since > REFILL_DAYS) return null;
    var off = gc.fromGoal === 'cut' ? 'came off your cut' : 'stepped your calories up';
    return { key: 'refill', tone: 'good', score: 0.9, action: null,
      facts: { upKcal: up, sinceDays: r0(since), fromGoal: gc.fromGoal || null },
      text: 'You ' + off + ', about ' + k(up) + ' kcal a day more, so expect the scale up 0.5 to 1.5 kg over the first few days. '
        + 'That is the carbs your muscles store refilling, with about 3 g of water held with each gram, not fat: a kilo of fat takes about 7,700 kcal over maintenance, and your check-ins will not cut your food for it.' };
  }

  var RULES = [refill, weekendDrift, proteinGap, pace, trainingFuel, sleepAppetite, blindSpot, fibreLow, consistency];

  /* Every finding that applies, most important first. `recent` maps a key to the ISO date it was last
     shown; a finding seen inside `cooldownDays` drops down the order so the same sentence does not
     greet someone every morning, but it is not deleted, because a true thing is still true. */
  function findings(input, opts) {
    opts = opts || {};
    var g = digest(input);
    if (g.fullDays < MIN_LOGGED) return [];
    var recent = opts.recent || {};
    var today = opts.today || null;
    var cool = opts.cooldownDays == null ? 4 : opts.cooldownDays;
    var out = [];
    RULES.forEach(function (fn) { var f = fn(input, g); if (f) out.push(f); });
    out.forEach(function (f) {
      var seen = recent[f.key];
      f.rank = f.score - (seen && today && (Date.parse(today) - Date.parse(seen)) / 864e5 < cool ? 1 : 0);   // any fresh finding outranks a recent one
    });
    return out.sort(function (a, b) { return b.rank - a.rank; });
  }

  // The one the buddy says today, or null.
  function pick(input, opts) { var f = findings(input, opts); return f.length ? f[0] : null; }

  /* What the model may answer with. Validated here rather than trusted: the action must be one the
     app already handles, the text must be a couple of plain sentences, and a reply that fails either
     is treated as no reply, so the free finding stands in rather than something half-formed. */
  var ACTIONS = ['log', 'cook', 'progress', 'train', 'checkin', 'none'];
  function parseAI(raw) {
    if (!raw) return null;
    var s = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    var j;
    try { j = JSON.parse(s.slice(a, b + 1)); } catch (_) { return null; }
    var text = typeof j.text === 'string' ? j.text.replace(/\s+/g, ' ').split(String.fromCharCode(8212)).join(', ').trim() : '';
    if (text.length < 20 || text.length > 320) return null;
    if (/[*#`]/.test(text)) return null;
    var action = ACTIONS.indexOf(j.action) >= 0 && j.action !== 'none' ? j.action : null;
    var key = typeof j.key === 'string' ? j.key.slice(0, 32) : 'ai';
    return { text: text, action: action, key: key };
  }

  /* THE FIX FOR TODAY'S PROTEIN GAP, from their own history. "38g protein to go" is a number the
     macro card already shows; "your usual chicken wrap covers 31g of it" is something to do about it.
     Only foods they have logged at least twice (so it is a habit, not a one-off), lean enough to be
     worth suggesting (6g+ protein per 100 kcal, which keeps a chicken wrap and drops a cheese toastie), and small enough to fit the calories left. Prefers
     the one that covers most of the gap without wildly overshooting it.
     entries: [{ date, name, kcal, protein }] from roughly the last month, today excluded. */
  function proteinFix(entries, gapG, kcalLeft) {
    if (!(gapG >= 10)) return null;
    var by = {};
    (entries || []).forEach(function (e) {
      if (!e || !e.name || !(e.protein > 0) || !(e.kcal > 0)) return;
      var k = String(e.name).trim().toLowerCase();
      var b = by[k] || (by[k] = { name: String(e.name).trim(), protein: [], kcal: [], days: {} });
      b.protein.push(e.protein); b.kcal.push(e.kcal); b.days[e.date] = 1;
    });
    var med = function (xs) { var s = xs.slice().sort(function (a, b) { return a - b; }); return s[Math.floor(s.length / 2)]; };
    var best = null;
    Object.keys(by).forEach(function (k) {
      var b = by[k];
      if (Object.keys(b.days).length < 2) return;
      var p = Math.round(med(b.protein)), kc = Math.round(med(b.kcal));
      if (p < Math.min(15, gapG * 0.5) || p / (kc / 100) < 6) return;
      if (kcalLeft != null && kc > Math.max(kcalLeft, 0) + 50) return;
      if (p > gapG * 1.6 + 10) return;
      var cover = Math.min(p, gapG) / gapG;
      var score = cover - Math.max(0, p - gapG) / gapG * 0.3;
      if (!best || score > best.score) best = { name: b.name, protein: p, kcal: kc, score: score };
    });
    return best ? { name: best.name, protein: best.protein, kcal: best.kcal } : null;
  }

  var Insight = { digest: digest, findings: findings, pick: pick, parseAI: parseAI, proteinFix: proteinFix, ACTIONS: ACTIONS, MIN_LOGGED: MIN_LOGGED, fullDay: fullDay };
  root.Insight = Insight;
  if (typeof module !== 'undefined' && module.exports) module.exports = Insight;
})(typeof window !== 'undefined' ? window : globalThis);
