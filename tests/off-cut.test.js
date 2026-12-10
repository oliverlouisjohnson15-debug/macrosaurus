'use strict';
/* Coming off a cut, walked through the goal screen.
 *
 * Ending a cut early from Settings (Fat loss -> Maintain) is a real path people take, and it skipped
 * everything a phase that ran to its date got: the review, a sensible protein hand-over and a clean
 * profile. These pin what it does now:
 *   - the week's high and low days are priced on the goal screen before saving,
 *   - Maintain saves a pace of 0 and the old `goals` record follows the profile,
 *   - adaptive protein holds the cut's figure for four weeks instead of dropping on day one,
 *   - the cut just ended is offered for review on Today, as one cut across back-to-back phases.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount } = require('./helpers/app.js');

const A = app();
const E = require('../app/engine.js');
const same = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);
const TODAY = '2026-12-10';   // a Thursday
const realToday = A.Store.todayISO;
const at = (iso, fn) => { A.Store.todayISO = () => iso; try { return fn(); } finally { A.Store.todayISO = realToday; } };
const shift = (iso, n) => A.shiftISO(iso, n);

function cutting() {
  const db = A.Store.defaultState();
  db.profile = {
    sex: 'male', age: 32, heightCm: 175, weightKg: 82, bodyFatPct: 22, weight_unit: 'kg',
    activityLevel: 'very', goalType: 'cut', rateKgPerWeek: 0.84, dietStyle: 'balanced', goalWeightKg: 80,
    proteinMode: 'adaptive', checkinDay: 5,
    carryover: { enabled: false, mode: 'dispersed', capKcal: 400 },
    cycling: { enabled: true, highDays: [6], lowDays: [0], levels: { 6: 2 }, deltaPct: 0.25, lowPct: 0.1, flex: true },
  };
  db.buddy = { name: 'Rex' };
  db.goals = { goal_type: 'cut', rate_per_week_kg: 0.75 };
  db.targets = [{ id: 't1', effective_date: shift(TODAY, -20), source: 'goal-change', kcal: 1971, protein_g: 170, carbs_g: 160, fat_g: 67, estimatedTDEE: 2796 }];
  db.expenditure = { kcal: 2796, n: 10, q: 1, kg: 83.55, updated: shift(TODAY, -21) };
  db.last_checkin = TODAY;
  for (let i = 30; i >= 0; i--) db.weight_entries.push({ id: 'w' + i, date: shift(TODAY, -i), scale_weight: +(84.2 - (30 - i) * 0.07).toFixed(2) });
  A.recomputeTrend(db);
  // Two back-to-back phases: the deadline was moved once, which closes one and opens the next.
  db.phase_log = [{ id: 'p1', goalType: 'cut', start: shift(TODAY, -31), end: shift(TODAY, 11), startKg: 85.62, goalKg: 80, rate: 0.78,
    applied: { start: shift(TODAY, -31), end: shift(TODAY, -20) }, outcome: { endedOn: shift(TODAY, -20), endKg: 83.55, hit: false, reason: 'ended' } }];
  db.phase = { id: 'p2', goalType: 'cut', start: shift(TODAY, -20), end: shift(TODAY, 13), startKg: 83.55, goalKg: 80, rate: 0.84, capKg: 0.84, maintainDays: 14,
    applied: { start: shift(TODAY, -20), end: null }, outcome: null, reviewOn: null };
  return db;
}

function toMaintain(db) {
  const seen = {};
  const ui = at(TODAY, () => mount(A.GoalEditor, { db, update: (fn) => fn(db), showToast() {}, onDone() {} }));
  try {
    at(TODAY, () => ui.click('Maintain'));
    seen.text = ui.text;
    at(TODAY, () => ui.click('Save & update goal'));
    at(TODAY, () => ui.click('Confirm & update'));
  } finally { ui.unmount(); }
  return seen;
}

test('the goal screen prices the weekly shape before a cut becomes maintenance', () => {
  const db = cutting();
  const { text } = toMaintain(db);
  assert.match(text, /Your week: Sat [\d,]+ · Sun [\d,]+ · other days [\d,]+/, text.slice(0, 600));
  assert.match(text, /scale up 0\.5 to 1\.5 kg/);
});

test('Maintain saves no pace, and the old goals record follows the profile', () => {
  const db = cutting();
  toMaintain(db);
  assert.strictEqual(db.profile.goalType, 'maintain');
  assert.strictEqual(db.profile.rateKgPerWeek, 0);
  same(db.goals, { goal_type: 'maintain', rate_per_week_kg: 0 });
  // And coming back to a cut starts the pace at the steady default, not at nothing.
  const ui = at(TODAY, () => mount(A.GoalEditor, { db, update: (fn) => fn(db), showToast() {}, onDone() {} }));
  try { at(TODAY, () => ui.click('Fat loss')); assert.match(ui.text, /Pace: 0\.5 kg a week/); } finally { ui.unmount(); }
});

test('adaptive protein holds the cut figure for four weeks, then eases to the maintenance band', () => {
  const db = cutting();
  const cutRec = at(TODAY, () => E.proteinRecommendation(A.withActivity(db.profile)));
  toMaintain(db);
  const t = db.targets[db.targets.length - 1];
  assert.strictEqual(t.effective_date, TODAY);
  assert.ok(db.profile.postCut && db.profile.postCut.gPerKgLBM === cutRec.gPerKgLBM, JSON.stringify(db.profile.postCut));
  assert.strictEqual(db.profile.postCut.until, shift(TODAY, 27));
  assert.strictEqual(t.protein_g, cutRec.grams, 'held at the cut figure on the day it ends');
  const plain = E.proteinRecommendation(Object.assign({}, A.withActivity(db.profile), { postCutGPerKgLBM: null }));
  assert.ok(plain.grams < cutRec.grams - 10, 'without the hold it would drop: ' + plain.grams + ' vs ' + cutRec.grams);
  // Inside the window the hold is in force; the day after it ends it is not.
  assert.ok(at(shift(TODAY, 27), () => A.withActivity(db.profile)).postCutGPerKgLBM > 0);
  assert.ok(!at(shift(TODAY, 28), () => A.withActivity(db.profile)).postCutGPerKgLBM);
});

test('the engine never lets the hold past the cut band, and ignores it on a cut', () => {
  const p = { sex: 'male', weightKg: 82, heightCm: 175, age: 32, bodyFatPct: 22, goalType: 'maintain', rateKgPerWeek: 0, avgSteps: 12000, gymSessionsPerWeek: 5 };
  const base = E.proteinRecommendation(p);
  assert.strictEqual(E.proteinRecommendation(Object.assign({}, p, { postCutGPerKgLBM: 9 })).gPerKgLBM, 3.1);
  assert.strictEqual(E.proteinRecommendation(Object.assign({}, p, { postCutGPerKgLBM: 1 })).gPerKgLBM, base.gPerKgLBM, 'a lower figure never pulls it down');
  const cut = Object.assign({}, p, { goalType: 'cut', rateKgPerWeek: 0.5 });
  assert.strictEqual(E.proteinRecommendation(Object.assign({}, cut, { postCutGPerKgLBM: 3 })).gPerKgLBM, E.proteinRecommendation(cut).gPerKgLBM);
});

test('a typed gram target is left exactly where it is', () => {
  const db = cutting();
  db.profile.proteinManualG = 170;
  toMaintain(db);
  assert.strictEqual(db.targets[db.targets.length - 1].protein_g, 170);
});

test('the cut just ended is offered for review on Today, as one cut, until Done', () => {
  const db = cutting();
  toMaintain(db);
  const r = A.endedCutReview(db, TODAY);
  assert.ok(r, 'offered');
  assert.strictEqual(r.start, shift(TODAY, -31), 'back-to-back phases read as one cut');
  assert.strictEqual(r.startKg, 85.62);
  assert.strictEqual(r.end, TODAY);
  assert.ok(A.endedCutReview(db, shift(TODAY, 14)), 'still there a fortnight on');
  assert.ok(!A.endedCutReview(db, shift(TODAY, 15)), 'gone after that');
  const ui = at(TODAY, () => mount(A.PhaseReviewCard, { db, update: (fn) => fn(db), showToast() {}, ended: r }));
  try {
    assert.match(ui.text, /Your cut is done/);
    assert.match(ui.text, /on maintenance now/);
    at(TODAY, () => ui.click('Done'));
  } finally { ui.unmount(); }
  assert.strictEqual(db.phase_log[db.phase_log.length - 1].reviewedAt, TODAY);
  assert.ok(!A.endedCutReview(db, TODAY), 'not offered again');
});

test('a phase that runs to its date still gets the held protein when it hands over to maintenance', () => {
  const db = cutting();
  const cutRec = at(TODAY, () => E.proteinRecommendation(A.withActivity(db.profile)));
  const end = db.phase.end;
  at(shift(end, 1), () => A.applyPhaseTransitions(db, shift(end, 1)));
  assert.strictEqual(db.profile.goalType, 'maintain');
  assert.ok(db.profile.postCut && db.profile.postCut.gPerKgLBM >= cutRec.gPerKgLBM - 0.05, JSON.stringify(db.profile.postCut));
  const t = db.targets[db.targets.length - 1];
  assert.strictEqual(t.source, 'goal-change');
  assert.ok(t.protein_g >= at(shift(end, 1), () => E.proteinRecommendation(Object.assign({}, A.withActivity(db.profile), { postCutGPerKgLBM: null }))).grams + 10);
});

test('loading a maintenance profile that kept its cut pace clears it, once', () => {
  const s = A.Store.migrate({ profile: { goalType: 'maintain', rateKgPerWeek: 0.84 }, goals: { goal_type: 'cut', rate_per_week_kg: 0.75 } });
  assert.strictEqual(s.profile.rateKgPerWeek, 0);
  same(s.goals, { goal_type: 'maintain', rate_per_week_kg: 0 });
  const again = A.Store.migrate(s);
  same(again.goals, s.goals);
  const cut = A.Store.migrate({ profile: { goalType: 'cut', rateKgPerWeek: 0.6 }, goals: { goal_type: 'cut', rate_per_week_kg: 0.6 } });
  assert.strictEqual(cut.profile.rateKgPerWeek, 0.6, 'a cut keeps its pace');
});
