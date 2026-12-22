'use strict';
// The per-day carb/fat swap went missing in a redesign: the Food log kept the state and lost the
// control, and Today hid it behind the calorie figure. These hold the way in open on both.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount } = require('./helpers/app.js');

const A = app();
const S = A.Store;
const today = S.todayISO();
const tomorrow = A.shiftISO(today, 1);
const account = () => S.migrate({
  meal_templates: [{ id: 'm_1', user_id: 'u', name: 'Breakfast', sort_order: 0 }],
  log_entries: [],
  targets: [{ id: 't1', user_id: 'u', effective_date: today, kcal: 2400, protein_g: 180, carbs_g: 250, fat_g: 70 }],
  profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 84, activityLevel: 'moderate', goalType: 'cut' },
});
// A stepper since 49-cohesion (note 03): 50 kcal a press.
const slider = r => r.doc.body.querySelector('[role="group"][aria-label^="Shift the day"]');
const toFat = r => r.doc.body.querySelector('button[aria-label="50 kcal more to fat"]');

test('Food log: the swap opens for the day on screen and changes only that day', () => {
  const db = account();
  const r = mount(A.FoodLog, { db, update: fn => { fn(db); }, openLog() {}, showToast() {} });
  try {
    r.clickEl(r.host.querySelector('button[aria-label="Next day"]'));
    const before = A.effectiveTarget(db, tomorrow).eff;
    r.tap(r.findEl('Swap carbs and fat'));
    assert.ok(slider(r), 'the stepper should be open');
    // One press: this harness's update() doesn't re-render, so a second press would start from 0 again.
    r.clickEl(toFat(r));
    assert.deepEqual(Object.keys(db.day_overrides), [tomorrow]);
    assert.equal(db.day_overrides[tomorrow].shiftKcal, 50);
    const after = A.effectiveTarget(db, tomorrow).eff;
    assert.equal(after.kcal, before.kcal);
    assert.equal(after.protein_g, before.protein_g);
    assert.equal(after.fat_g, before.fat_g + Math.round(50 / 9));
    assert.ok(after.carbs_g < before.carbs_g);
  } finally { r.unmount(); }
});

test('Today: carbs and fat offer the swap, protein and fibre do not', () => {
  const et = { eff: { kcal: 2236, protein_g: 170, carbs_g: 230, fat_g: 70 } };
  const tot = { kcal: 1135, protein: 114, carbs: 123, fat: 22, fiber: 20 };
  let opened = 0;
  const r = mount(A.MacroColumns, { strip: true, et, tot, entries: [], onLog() {}, onBalance: () => { opened++; } });
  try {
    for (const [name, offers] of [['Protein', false], ['Carbs', true], ['Fat', true], ['Fibre', false]]) {
      r.clickEl(r.host.querySelector('button[aria-label^="' + name + ',"]'));
      assert.equal(r.has('Swap carbs and fat'), offers, name);
    }
    r.clickEl(r.host.querySelector('button[aria-label^="Carbs,"]'));
    r.click('Swap carbs and fat');
    assert.equal(opened, 1);
  } finally { r.unmount(); }
});
