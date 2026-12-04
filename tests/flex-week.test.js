'use strict';
/* Weekly shape v3: set days and flex days (design-plans/42/02).
 *
 * The rule MacroFactor's collaborative budget and Carbon's planner use: the week's total is fixed,
 * a day you set is fixed at its own amount, and every other day flexes, sharing the rest evenly.
 * A normal day can be kept steady (Carbon's lock), a set day can be fine-tuned by hand, and a choice
 * the week cannot take is refused on the screen before it happens.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../app/engine.js');
const { app, render } = require('./helpers/app.js');

const A = app();
const J = (x) => JSON.parse(JSON.stringify(x));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const F = (o) => Object.assign({ enabled: true, flex: true, highDays: [], lowDays: [], deltaPct: 0.15 }, o);

test('set days are fixed and the flex days share the rest evenly', () => {
  const w = E.cyclingWeek(F({ highDays: [5, 6], levels: { 6: 2 } }), 2000, 1200);
  assert.strictEqual(w.deltas[5], 300);
  assert.strictEqual(w.deltas[6], 600);
  [0, 1, 2, 3, 4].forEach(d => assert.strictEqual(w.deltas[d], -180));
  assert.strictEqual(sum(w.deltas), 0);
  assert.deepStrictEqual(w.flexDays, [0, 1, 2, 3, 4]);
});

test('a very high day paid by a very low day leaves the weekdays exactly where they were', () => {
  const w = E.cyclingWeek(F({ highDays: [6], lowDays: [0], levels: { 6: 2, 0: -2 } }), 2000, 1200);
  assert.deepStrictEqual(w.deltas, [-600, 0, 0, 0, 0, 0, 600]);
});

test('low days only hand what they save to the flex days, and stay their size below them', () => {
  const w = E.cyclingWeek(F({ lowDays: [0, 3] }), 2000, 1200);
  assert.strictEqual(w.deltas[1] - w.deltas[0], 300, 'Sunday sits 300 below a flex day');
  assert.strictEqual(w.deltas[1] - w.deltas[3], 300);
  assert.ok(w.deltas[1] > 0, 'the flex days go up');
  assert.strictEqual(sum(w.deltas), 0);
});

test('a low day is always visibly below the flex days (the account that found it)', () => {
  // Fri and Sat +25%, Sun -10% on 1,971: measured from the usual day, Sunday landed on exactly the
  // flex days' 1,774. Measured from the flex days it sits 197 under them.
  const w = E.cyclingWeek(F({ highDays: [5, 6], lowDays: [0], deltaPct: 0.25, lowPct: 0.1, adj: { 5: 0 } }), 1971, 1500);
  assert.strictEqual(w.deltas[1] - w.deltas[0], 197);
  assert.ok(w.deltas[0] < w.deltas[1]);
  assert.strictEqual(sum(w.deltas), 0);
  assert.strictEqual(w.deltas[5], 493);
});

test('a kept day does not flex, and fine-tuning moves only its own day and the flex days', () => {
  const w = E.cyclingWeek(F({ highDays: [6], levels: { 6: 2 }, keepDays: [1, 2], adj: { 6: -100 } }), 2000, 1200);
  assert.strictEqual(w.deltas[6], 500);
  assert.strictEqual(w.deltas[1], 0);
  assert.strictEqual(w.deltas[2], 0);
  [0, 3, 4, 5].forEach(d => assert.strictEqual(w.deltas[d], -125));
  assert.deepStrictEqual(w.keptDays, [1, 2]);
});

test('the week always nets to zero, even when the share does not divide', () => {
  for (const cfg of [{ highDays: [5, 6], levels: { 6: 2 } }, { highDays: [0, 6] }, { highDays: [1, 3, 5] }, { lowDays: [2], highDays: [6], adj: { 6: 37 } }]) {
    const w = E.cyclingWeek(F(cfg), 2235, 1500);
    assert.strictEqual(sum(w.deltas), 0, JSON.stringify(cfg) + ' ' + w.deltas);
  }
});

test('flex days stop at the floor and the high days shrink to pay for it', () => {
  const w = E.cyclingWeek(F({ highDays: [1, 2, 3, 4], levels: { 1: 2, 2: 2, 3: 2, 4: 2 } }), 2235, 1500);
  assert.strictEqual(w.floorLimited, true);
  [0, 5, 6].forEach(d => assert.strictEqual(2235 + w.deltas[d], 1500));
  assert.strictEqual(sum(w.deltas), 0);
  assert.ok(w.deltas[1] < w.asked[1]);
});

test('with no day left to flex the low days pay for the high ones between them', () => {
  const w = E.cyclingWeek(F({ highDays: [1, 3, 5], lowDays: [0, 2, 4, 6] }), 2000, 1200);
  assert.strictEqual(w.unbalanced, false);
  assert.strictEqual(sum(w.deltas), 0);
  [1, 3, 5].forEach(d => assert.strictEqual(w.deltas[d], 300));
  [0, 2, 4, 6].forEach(d => assert.strictEqual(w.deltas[d], -225));
  const all = E.cyclingWeek(F({ highDays: [6], keepDays: [0, 1, 2, 3, 4, 5] }), 2000, 1200);
  assert.strictEqual(all.unbalanced, true, 'every other day kept: nobody can pay');
  assert.strictEqual(sum(all.deltas), 0);
});

test('a plan saved before flex reads exactly as it did', () => {
  const old = { enabled: true, highDays: [6], lowDays: [0, 3], deltaPct: 0.15 };
  assert.strictEqual(E.cyclingWeek(old, 2000, 1200).deltas[0], -150, 'low days still split the bill');
  assert.strictEqual(E.cyclingWeek(old, 2000, 1200).flex, undefined);
});

test('setting a level writes flex, and drops that day\'s fine-tune and keep', () => {
  const c = F({ highDays: [6], levels: { 6: 2 }, adj: { 6: 50, 5: 0 }, keepDays: [1, 2] });
  const out = J(A.setDayLevel(c, 1, 1));
  assert.strictEqual(out.flex, true);
  assert.deepStrictEqual(out.keepDays, [2]);
  assert.deepStrictEqual(out.adj, { 6: 50 });
  assert.strictEqual(J(A.setDayLevel(c, 6, 1)).adj, undefined);
});

test('a hand-tuned or kept week is Custom', () => {
  assert.strictEqual(A.activePresetOf(F({ highDays: [0, 6] })), 'weekend');
  assert.strictEqual(A.activePresetOf(F({ highDays: [0, 6], adj: { 6: 50 } })), 'custom');
  assert.strictEqual(A.activePresetOf(F({ highDays: [0, 6], keepDays: [3] })), 'custom');
});

test('the plan history records flex, fine-tunes and kept days', () => {
  const db = A.Store.defaultState();
  db.profile = Object.assign({}, db.profile, { cycling: { enabled: true, highDays: [6], lowDays: [], deltaPct: 0.15 } });
  db.targets = [{ id: 't1', effective_date: '2026-01-01', kcal: 2000, protein_g: 160, carbs_g: 200, fat_g: 65 }];
  const next = F({ highDays: [6], adj: { 6: 50 }, keepDays: [2] });
  const pend = A.pendingCyclingChange(db, next, A.Store.todayISO(), A.Store.todayISO());
  assert.ok(pend);
  assert.strictEqual(pend.entry.flex, true);
  assert.deepStrictEqual(J(pend.entry.adj), { 6: 50 });
  assert.deepStrictEqual(pend.entry.keepDays, [2]);
  assert.strictEqual(A.pendingCyclingChange(Object.assign({}, db, { profile: Object.assign({}, db.profile, { cycling: next }) }), next, A.Store.todayISO(), A.Store.todayISO()), null, 'no change, no entry');
});

const account = (cycling, kcal) => {
  const db = A.Store.defaultState();
  const today = A.Store.todayISO();
  db.profile = Object.assign({}, db.profile, {
    sex: 'male', age: 32, heightCm: 178, weightKg: 84, bodyFatPct: 22, activityLevel: 'moderate', goalType: 'cut',
    rateKgPerWeek: 0.5, dietStyle: 'balanced', carryover: { enabled: false, mode: 'dispersed', capKcal: 400 }, cycling,
  });
  db.targets = [{ id: 't1', effective_date: A.shiftISO(today, -30), kcal: kcal || 2000, protein_g: 160, carbs_g: 200, fat_g: 65 }];
  db.last_checkin = today;
  return db;
};
const screen = (db) => render(A.WeeklyShapeScreen, { db, update() {}, onBack() {}, onOpen() {} });

test('the screen: a fixed total, flex days named with their share, and the picked day fine-tunable', () => {
  const low = screen(account(F({ highDays: [5, 6], lowDays: [0], deltaPct: 0.25, lowPct: 0.1 }), 1971));
  assert.ok(/Sunday 197 kcal below your other days/.test(low.text), low.text.slice(0, 1500));
  const r = screen(account(F({ highDays: [5, 6], levels: { 6: 2 } })));
  assert.ok(/kcal a week[\s\S]{0,200}always/.test(r.text), r.text.slice(0, 400));
  assert.ok(/Every Saturday: very high, 2,600 kcal/.test(r.html));
  assert.ok(/The 5 flex days chip in 180 kcal each/.test(r.text), r.text.slice(0, 1500));
  assert.ok(/Fine-tune this day/.test(r.text), 'the first set day is open, with its fine-tune');
  assert.ok(!/High-day boost/.test(r.text), 'no global size sliders on a flex week');
  assert.ok(/Fri up, Sat big/.test(r.text));
});

test('the screen: a normal day can be kept steady, and a cancelled-out week says the weekdays stay put', () => {
  const r = screen(account(F({ highDays: [6], lowDays: [0], levels: { 6: 2, 0: -2 }, keepDays: [3] }), 2235));
  assert.ok(/Every Wednesday: kept steady, 2,235 kcal/.test(r.html), r.html.slice(0, 200));
  assert.ok(/Sunday covers Saturday exactly/.test(r.text), r.text.slice(0, 1500));
  const even = screen(account({ enabled: false, highDays: [], lowDays: [], deltaPct: 0.15 }));
  assert.ok(/Keep \w+day steady/.test(even.text), 'today is open on an even week, with its keep switch');
});

test('the screen refuses a level that would take the flex days through the floor, and says why', () => {
  // Floor 1,500 on an 1,800 day: 300 kcal of room. Mon high, Tue very high, Wed high asks 1,080 of
  // four flex days (270 each, fine); Monday going very high would ask 337 of each.
  const r = screen(account(F({ highDays: [1, 2, 3], levels: { 2: 2 } }), 1800));
  assert.ok(/aria-disabled="true"[^>]*>(?:(?!<\/button>).)*Very high/.test(r.html), 'very high is dimmed for Monday');
  assert.ok(/very high aren\u2019t available: a day would drop below your floor of 1,500 kcal/.test(r.text), r.text.slice(0, 1800));
});
