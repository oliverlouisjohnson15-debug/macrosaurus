'use strict';
/* Changing the weekly shape partway through a check-in window.
 *
 * Two promises: a day already eaten keeps the number it ran on, and the window still lands on its
 * total (the days left absorb the difference, cyclingSpread). These run the app's own change path
 * (pendingCyclingChange) on a fixed window, Wednesday 2 Dec to Tuesday 8 Dec 2026 (check-in day
 * Wednesday), with the plan that found the low-day bug: Fri and Sat +25%, Sun -10%, on 1,971 kcal.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../app/engine.js');
const { app } = require('./helpers/app.js');

const A = app();
const WS = '2026-12-02', N = 7;
const BASE = 1971;
const window_ = () => Array.from({ length: N }, (_, i) => A.shiftISO(WS, i));
const EVEN = { enabled: false, highDays: [], lowDays: [], deltaPct: 0.25 };
const MINE = { enabled: true, flex: true, highDays: [5, 6], lowDays: [0], deltaPct: 0.25, lowPct: 0.1 };

function account(plan) {
  const db = A.Store.defaultState();
  db.profile = Object.assign({}, db.profile, { sex: 'male', age: 32, heightCm: 178, weightKg: 83, bodyFatPct: 22,
    activityLevel: 'moderate', goalType: 'cut', rateKgPerWeek: 0.5, checkinDay: 3, cycling: plan, cyclingHistory: [] });
  db.targets = [{ id: 't1', effective_date: '2026-11-01', kcal: BASE, protein_g: 170, carbs_g: 160, fat_g: 67 }];
  db.last_checkin = WS;
  return db;
}
const floorOf = (db) => E.kcalFloor(db.profile);
// The cycling part of each day in the window, read the way the app composes a day.
const deltas = (db) => window_().map(d => E.cyclingDeltaOn(db.profile.cycling, db.profile.cyclingHistory, d, (E.targetOn(db.targets, d) || {}).kcal, floorOf(db)));
// Change the plan "on" a given day, through the app's own path.
function changeOn(db, next, day) {
  const pend = A.pendingCyclingChange(db, next, day, WS);
  if (pend) db.profile.cyclingHistory = pend.history;
  db.profile.cycling = next;
  return pend;
}
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('switching on a shape mid-week: days eaten stay put, the rest absorb it, the week nets', () => {
  const db = account(EVEN);
  const before = deltas(db);
  changeOn(db, MINE, '2026-12-04');                       // Friday, day 3
  const after = deltas(db);
  assert.deepStrictEqual(after.slice(0, 2), before.slice(0, 2), 'Wed and Thu were eaten on an even plan');
  assert.ok(Math.abs(sum(after)) <= 3, 'the window nets: ' + after);
  const [fri, sat, sun, mon, tue] = after.slice(2);
  assert.ok(fri > 0 && sat > 0, 'Fri and Sat are up');
  assert.ok(sun < mon && sun < tue, 'Sunday is still the low day of what is left: ' + after);
});

test('switching it off after the big days were eaten: they stay, the rest pay them back', () => {
  const db = account(EVEN);
  changeOn(db, MINE, '2026-12-04');
  const mid = deltas(db);
  changeOn(db, EVEN, '2026-12-06');                       // Sunday, after Fri and Sat
  const after = deltas(db);
  assert.deepStrictEqual(after.slice(0, 4), mid.slice(0, 4), 'Wed to Sat keep what they ran on');
  assert.ok(Math.abs(sum(after)) <= 3, after.join(' '));
  assert.ok(after.slice(4).every(x => x < 0), 'the days left come down to pay for the big ones');
});

test('editing a day already eaten this week does not reach back', () => {
  const db = account(MINE);
  db.profile.cyclingHistory = [Object.assign({ effective_date: null }, MINE)];
  const before = deltas(db);
  changeOn(db, Object.assign({}, MINE, { levels: { 6: 2 } }), '2026-12-07');   // Saturday very high, on Monday
  const after = deltas(db);
  assert.deepStrictEqual(after.slice(0, 5), before.slice(0, 5), 'Wed to Sun are history');
  assert.ok(Math.abs(sum(after)) <= 3);
});

test('a fine-tune mid-week moves only what is left', () => {
  const db = account(MINE);
  db.profile.cyclingHistory = [Object.assign({ effective_date: null }, MINE)];
  const before = deltas(db);
  changeOn(db, Object.assign({}, MINE, { adj: { 0: -100 } }), '2026-12-05');   // Sunday deeper, on Saturday
  const after = deltas(db);
  assert.deepStrictEqual(after.slice(0, 3), before.slice(0, 3));
  assert.ok(after[4] < before[4], 'Sunday went deeper');
  assert.ok(Math.abs(sum(after)) <= 3);
});

test('several edits on one day are one change', () => {
  const db = account(EVEN);
  changeOn(db, MINE, '2026-12-04');
  const n1 = db.profile.cyclingHistory.length;
  changeOn(db, Object.assign({}, MINE, { highDays: [6] }), '2026-12-04');
  assert.strictEqual(db.profile.cyclingHistory.length, n1, 'the second edit replaced the first');
  assert.ok(Math.abs(sum(deltas(db))) <= 3);
});

test('a change on the last day of the window can only even it out', () => {
  const db = account(EVEN);
  changeOn(db, MINE, '2026-12-08');
  assert.ok(deltas(db).every(x => x === 0), 'nothing left to shape, so nothing moves: ' + deltas(db));
});

test('a new calorie target mid-week keeps the eaten days and stays within a few kcal of the week', () => {
  const db = account(MINE);
  db.profile.cyclingHistory = [Object.assign({ effective_date: null }, MINE)];
  const before = deltas(db);
  db.targets.push({ id: 't2', effective_date: '2026-12-05', kcal: 1800, protein_g: 170, carbs_g: 120, fat_g: 60 });
  const after = deltas(db);
  assert.deepStrictEqual(after.slice(0, 3), before.slice(0, 3), 'Wed to Fri ran on the old target');
  // The days left are sized from the new target, so the window drifts by the difference between
  // the two bases' shares: small, and evening out settles it from what was actually eaten.
  assert.ok(Math.abs(sum(after)) <= 60, 'drift ' + sum(after));
  const kc = window_().map((d, i) => E.targetOn(db.targets, d).kcal + after[i]);
  assert.ok(kc.every(k => k >= floorOf(db)), 'no day under the floor: ' + kc);
  assert.ok(kc[4] < kc[5], 'Sunday still low: ' + kc);
});
