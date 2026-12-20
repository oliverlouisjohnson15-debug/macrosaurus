'use strict';
// design-plans/47 on screen: a menu pick shows as a forecast in the diary with its camera on the
// row, the Menu tab leads with "here? Snap it" while one is waiting, and settling it records the
// whole plate (for next time) with an Undo that puts back exactly what was there.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount } = require('./helpers/app.js');

const A = app();
const S = A.Store;
const today = S.todayISO();
const MEALS = [{ id: 'm_3', user_id: 'u', name: 'Dinner', sort_order: 0 }];
const ctx = (over) => Object.assign({ v: 1, kind: 'menu', place: 'Dishoom', dish: 'Chicken ruby', description: 'Tikka chicken in a buttery tomato curry, with rice',
  section: 'Curries', price: '£15.90', published: false, kcal_low: 690, kcal_high: 1010, tweak: '', forecast: { kcal: 850, protein: 52, carbs: 78, fat: 34 }, at: 1 }, over || {});
const forecast = (over) => Object.assign({ id: 'f1', user_id: 'u', date: today, meal_id: 'm_3', ref_type: 'food', name: 'Chicken ruby', source: 'ai_estimate',
  qty_label: '1 portion', computed_macros: { kcal: 850, protein: 52, carbs: 78, fat: 34, fiber: 4 }, est_ctx: ctx() }, over || {});
const account = (entries) => S.migrate({
  meal_templates: MEALS, log_entries: entries,
  targets: [{ id: 't1', user_id: 'u', effective_date: today, kcal: 2400, protein_g: 180, carbs_g: 250, fat_g: 70 }],
  profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 84, activityLevel: 'moderate', goalType: 'cut' },
});
const live = (db) => { const toasts = []; return { db, toasts, update: (fn) => { fn(db); }, toast: (m, a, fn) => toasts.push({ m, a, fn }) }; };

test('the diary keeps the menu context through a load, and shows the forecast with its camera', () => {
  const db = account([forecast()]);
  assert.ok(db.log_entries[0].est_ctx, 'migrate keeps est_ctx');
  const m = mount(A.FoodLog, { db, update: () => {}, openLog: () => {}, showToast: () => {} });
  try {
    assert.ok(m.has('From the menu'), m.text.slice(0, 300));
    assert.ok(!m.has('1 portion'), 'the tag stands in for the amount');
    assert.ok(m.host.querySelector('[aria-label="Photograph Chicken ruby to settle it"]'), 'camera on the row');
  } finally { m.unmount(); }
});

test('once settled, the row is an ordinary row again', () => {
  const db = account([forecast({ photo_updated_at: 5 })]);
  const m = mount(A.FoodLog, { db, update: () => {}, openLog: () => {}, showToast: () => {} });
  try {
    assert.ok(!m.has('From the menu'));
    assert.ok(m.has('1 portion'));
    assert.strictEqual(m.host.querySelector('[aria-label="Photograph Chicken ruby to settle it"]'), null);
  } finally { m.unmount(); }
});

test('the Menu tab leads with the dish waiting to be settled, and opens it', () => {
  const db = account([forecast()]);
  const got = [];
  const m = mount(A.MenuTab, { db, day: null, mealName: 'Dinner', planned: db.log_entries, onPick: () => {}, onAddItems: () => {}, onSettle: (id) => got.push(id) });
  try {
    assert.ok(m.has('Chicken ruby here? Snap it'), m.text.slice(0, 300));
    assert.ok(m.has('settles the 850 kcal'));
    m.click('Chicken ruby here? Snap it');
    assert.deepStrictEqual(got, ['f1']);
  } finally { m.unmount(); }
});

test('nothing waiting, no row; a dish typed in prices that dish', () => {
  const db = account([forecast({ photo_updated_at: 5 })]);
  const m = mount(A.MenuTab, { db, day: null, mealName: 'Dinner', planned: db.log_entries, onPick: () => {}, onAddItems: () => {}, onSettle: () => {} });
  try {
    assert.ok(!m.has('here? Snap it'));
    assert.ok(m.has('Read the menu'));
    const input = m.host.querySelector('input[placeholder="e.g. chicken katsu curry"]');
    assert.ok(input, 'the one-dish field');
    m.type(input, 'Chicken ruby');
    assert.ok(m.has('Price this dish'), m.text.slice(-300));
    assert.ok(!m.has('Read the menu'));
  } finally { m.unmount(); }
});

test('settling records the whole plate and how much was eaten, and Undo puts the forecast back', () => {
  const db = account([forecast()]);
  const L = live(db);
  const item = { name: 'Chicken ruby', qtyLabel: '0.5 portion', macros: { kcal: 480, protein: 28, carbs: 40, fat: 22, fiber: 2 },
    plate: { kcal: 960, protein: 56, carbs: 80, fat: 44, fiber: 4 }, portion: 0.5 };
  A.savePhotoUpdateWithUndo(L.update, L.toast, db.log_entries[0], item);
  const e = db.log_entries[0];
  assert.strictEqual(e.computed_macros.kcal, 480, 'the diary has what was eaten');
  assert.ok(e.photo_updated_at > 0);
  assert.strictEqual(e.est_ctx.settled.plate.kcal, 960, 'memory has the whole plate');
  assert.strictEqual(e.est_ctx.settled.eaten, 0.5);
  assert.strictEqual(e.est_ctx.place, 'Dishoom', 'the menu context survives the settle');
  assert.strictEqual(A.Engine.isMenuForecast(e), false);
  // And the next time it is on Dishoom's menu, that plate is what it is forecast at.
  const hit = A.Engine.plateFor(A.Engine.platesMemory(db.log_entries), 'Dishoom Kensington', 'Chicken Ruby');
  assert.strictEqual(hit.plate.kcal, 960);
  // Undo.
  assert.match(L.toasts[0].m, /850 → 480 kcal/);
  L.toasts[0].fn();
  assert.strictEqual(db.log_entries[0].computed_macros.kcal, 850);
  assert.strictEqual(db.log_entries[0].est_ctx.settled, undefined);
  assert.strictEqual(A.Engine.isMenuForecast(db.log_entries[0]), true);
});

test('a re-estimate of any other AI entry is unchanged: no menu context appears', () => {
  const db = account([forecast({ est_ctx: undefined })]);
  const L = live(db);
  A.savePhotoUpdateWithUndo(L.update, L.toast, db.log_entries[0], { name: 'Chicken ruby', macros: { kcal: 700, protein: 40, carbs: 60, fat: 30 } });
  assert.strictEqual(db.log_entries[0].est_ctx, undefined);
  assert.strictEqual(db.log_entries[0].computed_macros.kcal, 700);
});
