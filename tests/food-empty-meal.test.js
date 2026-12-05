'use strict';
// 44-tab-roots: an empty meal offers the same meal from the last time it was logged, priced, as one
// tap with Undo (DESIGN.md Page rules: price each option, Undo instead of confirm).
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount } = require('./helpers/app.js');

const A = app();
const S = A.Store;
const today = S.todayISO();
const yday = A.shiftISO(today, -1);
const MEALS = [{ id: 'm_1', user_id: 'u', name: 'Breakfast', sort_order: 0 }, { id: 'm_2', user_id: 'u', name: 'Lunch', sort_order: 1 }];
const entry = (id, date, meal, name, kcal) => ({ id, user_id: 'u', date, meal_id: meal, name, qty_label: '100 g', source: 'manual',
  computed_macros: { kcal, protein: 12, carbs: 60, fat: 8, fiber: 6 } });
const account = (extra) => S.migrate({
  meal_templates: MEALS,
  log_entries: [entry('e1', yday, 'm_1', 'Porridge', 380), entry('e2', yday, 'm_1', 'Banana', 105), entry('e3', today, 'm_2', 'Soup', 250)].concat(extra || []),
  targets: [{ id: 't1', user_id: 'u', effective_date: yday, kcal: 2400, protein_g: 180, carbs_g: 250, fat_g: 70 }],
  profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 84, activityLevel: 'moderate', goalType: 'cut' },
});

test('lastMealLike finds the same meal by name on the latest earlier day', () => {
  const last = A.lastMealLike(account(), today, 'breakfast');
  assert.strictEqual(last.date, yday);
  assert.deepStrictEqual(last.entries.map(e => e.name).sort(), ['Banana', 'Porridge']);
  assert.strictEqual(A.lastMealLike(account(), today, 'Dinner'), null);
  assert.strictEqual(A.fmtDayWord(yday, today), 'yesterday');
});

test('an empty meal offers yesterday\'s, priced, and one tap copies it with Undo', () => {
  const db = account();
  const toasts = [];
  const r = mount(A.FoodLog, { db, update: (fn) => { fn(db); }, openLog() {}, showToast: (...a) => toasts.push(a) });
  try {
    const btn = Array.from(r.host.querySelectorAll('button')).find(b => /^Same as yesterday/.test(b.getAttribute('aria-label') || ''));
    assert.ok(btn, 'no starting point on the empty breakfast: ' + r.text.slice(0, 300));
    assert.strictEqual(btn.getAttribute('aria-label'), 'Same as yesterday, 485 kcal, 2 items');
    r.tap(btn);
    const copied = db.log_entries.filter(e => e.date === today && e.meal_id === 'm_1');
    assert.deepStrictEqual(copied.map(e => e.name).sort(), ['Banana', 'Porridge']);
    const t = toasts.find(x => x[1] === 'Undo');
    assert.ok(t, 'the copy offers Undo: ' + JSON.stringify(toasts.map(x => x[0])));
    t[2]();
    assert.strictEqual(db.log_entries.filter(e => e.date === today && e.meal_id === 'm_1').length, 0);
  } finally { r.unmount(); }
});

test('a meal with nothing to repeat still just says so', () => {
  const db = account();
  db.log_entries = db.log_entries.filter(e => e.date === today);
  const r = mount(A.FoodLog, { db, update() {}, openLog() {}, showToast() {} });
  try {
    assert.ok(r.has('Nothing yet'), r.text.slice(0, 400));
    assert.ok(!r.has('Same as'), r.text.slice(0, 400));
  } finally { r.unmount(); }
});
