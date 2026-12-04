'use strict';
/* Very high and very low days (design-plans/42).
 *
 * A week used to have one size of high day and one size of low day. People run two high days of
 * different sizes ("Friday a bit up, Saturday a proper refeed") and rest days of different depths.
 * These pin that a day can lean two steps either way, that the week still nets to base and nothing
 * goes through the floor, that a plan saved before levels existed reads exactly as it did, and that
 * the screen prices each step before you pick it.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../app/engine.js');
const { app, render } = require('./helpers/app.js');

const A = app();
const sum = a => a.reduce((x, y) => x + y, 0);
const J = x => JSON.parse(JSON.stringify(x));

test('a very high day is twice a high day by default, and the normal days pay for both', () => {
  const w = E.cyclingWeek({ enabled: true, highDays: [5, 6], levels: { 6: 2 }, deltaPct: 0.15 }, 2000, 1200);
  assert.strictEqual(w.deltas[5], 300, 'Friday high, +15%');
  assert.strictEqual(w.deltas[6], 600, 'Saturday very high, +30%');
  assert.deepStrictEqual(J(w.levels), [0, 0, 0, 0, 0, 1, 2]);
  assert.deepStrictEqual(w.deltas.slice(0, 5), [-180, -180, -180, -180, -180]);
  assert.ok(Math.abs(sum(w.deltas)) <= 2);
});

test('a very high day takes its own size when set, capped at +50%', () => {
  const cfg = { enabled: true, highDays: [6], levels: { 6: 2 }, deltaPct: 0.15, bigPct: 0.25 };
  assert.strictEqual(E.cyclingDelta(cfg, 6, 2000, 1200), 500);
  assert.strictEqual(E.highPctAt(Object.assign({}, cfg, { bigPct: 0.9 }), 2), 0.5);
  // ...and never smaller than a plain high day.
  assert.strictEqual(E.highPctAt(Object.assign({}, cfg, { bigPct: 0.05 }), 2), 0.15);
});

test('a very low day pays twice a low day\'s share', () => {
  // Sat high (+300), Sun very low, Wed low: 300 split 2:1.
  const w = E.cyclingWeek({ enabled: true, highDays: [6], lowDays: [0, 3], levels: { 0: -2 }, deltaPct: 0.15 }, 2000, 1200);
  assert.strictEqual(w.deltas[0], -200);
  assert.strictEqual(w.deltas[3], -100);
  assert.deepStrictEqual([1, 2, 4, 5].map(d => w.deltas[d]), [0, 0, 0, 0], 'the normal days are left alone');
  assert.ok(Math.abs(sum(w.deltas)) <= 2);
});

test('when a low day tops out, the very low day takes the rest before the normal days are asked', () => {
  // Four very high days (2400 owed) on one low and one very low: low caps at 30% (600), very low at 40% (800),
  // the remaining 1000 falls on the one normal day... which cannot give it below the floor.
  const w = E.cyclingWeek({ enabled: true, highDays: [1, 2, 4, 5], lowDays: [0, 3], levels: { 0: -2, 1: 2, 2: 2, 4: 2, 5: 2 }, deltaPct: 0.15 }, 2000, 1200);
  assert.strictEqual(w.deltas[3], -600, 'low day at its 30% cap');
  assert.strictEqual(w.deltas[0], -800, 'very low day at its 40% cap');
  w.deltas.forEach(d => assert.ok(2000 + d >= 1200, 'nothing through the floor: ' + w.deltas.join(', ')));
  assert.ok(Math.abs(sum(w.deltas)) <= 4, 'still nets to base: ' + sum(w.deltas));
  assert.ok(w.floorLimited);
});

test('low days only: a very low day comes down twice as far', () => {
  const w = E.cyclingWeek({ enabled: true, lowDays: [0, 3], levels: { 0: -2 }, deltaPct: 0.15 }, 2000, 1200);
  assert.strictEqual(w.deltas[0], -600);
  assert.strictEqual(w.deltas[3], -300);
  assert.ok(Math.abs(sum(w.deltas)) <= 2);
});

test('a level only counts on a day that leans that way, so old plans read as they did', () => {
  const old = { enabled: true, highDays: [6], lowDays: [0, 3], deltaPct: 0.15 };
  const stale = Object.assign({}, old, { levels: { 2: 2, 6: -2 } });   // levels left on days that moved
  assert.deepStrictEqual(E.cyclingWeek(stale, 2000, 1200).deltas, E.cyclingWeek(old, 2000, 1200).deltas);
  assert.strictEqual(E.cyclingLevel(stale, 2), 0);
  assert.strictEqual(E.cyclingLevel(stale, 6), 1);
});

test('setDayLevel writes the lists and only the levels that are two steps out', () => {
  const c = A.setDayLevel({ enabled: true, highDays: [5], lowDays: [] }, 6, 2);
  assert.deepStrictEqual(J(c), { enabled: true, followTraining: false, highDays: [5, 6], lowDays: [], levels: { 6: 2 }, flex: true });
  const back = A.setDayLevel(c, 6, 1);
  assert.deepStrictEqual(J(back), { enabled: true, followTraining: false, highDays: [5, 6], lowDays: [], flex: true }, 'no levels key once nothing is very anything');
  assert.deepStrictEqual(J(A.setDayLevel(c, 0, -2)).levels, { 0: -2, 6: 2 });
  assert.strictEqual(A.setDayLevel(c, 6, 0).levels, undefined);
});

test('presets with a very high day are recognised, and a hand edit is Custom', () => {
  assert.strictEqual(A.activePresetOf({ enabled: true, highDays: [6], lowDays: [0], levels: { 6: 2, 0: -2 } }), 'custom', 'not a quick pick any more');
  assert.strictEqual(A.activePresetOf({ enabled: true, highDays: [5, 6], lowDays: [], levels: { 6: 2 } }), 'friSat');
  assert.strictEqual(A.activePresetOf({ enabled: true, highDays: [6], lowDays: [] }), 'custom');
  assert.strictEqual(A.weeklyShapeSummary({ enabled: true, highDays: [5, 6], lowDays: [0], levels: { 6: 2, 0: -2 }, deltaPct: 0.15 }),
    'Fri high +15% · Sat very high +30% · Sun very low');
});

test('the plan history records levels, so a day already eaten keeps its size', () => {
  const db = A.Store.defaultState();
  db.profile = Object.assign({}, db.profile, { cycling: { enabled: true, highDays: [6], lowDays: [], deltaPct: 0.15 } });
  db.targets = [{ id: 't1', effective_date: '2026-01-01', kcal: 2000, protein_g: 160, carbs_g: 200, fat_g: 65 }];
  const next = Object.assign({}, db.profile.cycling, A.setDayLevel(db.profile.cycling, 6, 2));
  const pend = A.pendingCyclingChange(db, next, A.Store.todayISO(), A.Store.todayISO());
  assert.ok(pend, 'a level change is a change');
  assert.deepStrictEqual(J(pend.entry.levels), { 6: 2 });
});

test('the Today breakdown names a very high day', () => {
  assert.strictEqual(A.cycLabel({ cyc: 600, cycKind: 'high', cycLevel: 2 }), 'Very high day');
  assert.strictEqual(A.cycLabel({ cyc: -400, cycKind: 'low', cycLevel: -2 }), 'Very low day');
});

test('the screen prices every step for the picked day and shows the very-high size', () => {
  const db = A.Store.defaultState();
  const today = A.Store.todayISO();
  db.profile = Object.assign({}, db.profile, {
    sex: 'male', age: 32, heightCm: 178, weightKg: 84, bodyFatPct: 22, activityLevel: 'moderate', goalType: 'cut',
    rateKgPerWeek: 0.5, dietStyle: 'balanced', carryover: { enabled: false, mode: 'dispersed', capKcal: 400 },
    cycling: { enabled: true, highDays: [5, 6], lowDays: [], levels: { 6: 2 }, deltaPct: 0.15 },
  });
  db.targets = [{ id: 't1', effective_date: A.shiftISO(today, -30), kcal: 2000, protein_g: 160, carbs_g: 200, fat_g: 65 }];
  db.last_checkin = today;
  const r = render(A.WeeklyShapeScreen, { db, update() {}, onBack() {}, onOpen() {} });
  assert.ok(/, very high day, 2600 kcal/.test(r.html), 'Saturday is very high at 2600: ' + r.text.slice(0, 400));
  assert.ok(/Very-high-day boost[\s\S]{0,120}\+30%/.test(r.text), 'a plan saved before flex keeps its size controls: ' + r.text.slice(0, 1600));
  assert.ok(/Every Saturday: very high, 2,600 kcal/.test(r.html), 'the usual-week chart names each column');
  assert.ok(/Friday 300 and Saturday 600 kcal up/.test(r.text), 'each high day named with its own figure: ' + r.text.slice(0, 1400));
  assert.ok(/aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Fri up, Sat big/.test(r.html), 'the preset is lit');
});
