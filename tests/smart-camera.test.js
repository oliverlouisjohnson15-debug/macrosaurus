'use strict';
// The smart camera behind the middle button (design-plans/52).
const { test } = require('node:test');
const assert = require('node:assert');
const React = require('react');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { app, render, mount } = require('./helpers/app.js');
const A = app();
const evalIn = (s) => require('node:vm').runInContext(s, A);
const settle = () => React.act(async () => { await new Promise(r => setTimeout(r, 20)); });
const LABEL = { kind: 'label', name: 'Oat bar', serving_g: 40, serving_label: '1 bar', per_serving: { kcal: 180, protein_g: 4, carbs_g: 24, fat_g: 7, fiber_g: 3 }, per_100g: {}, macros_estimated: false };
const MEAL = { name: 'Chilli and rice', kcal: 655, protein_g: 38, carbs_g: 78, fat_g: 19, fiber_g: 9, items: [{ name: 'Chilli', grams: 300, kcal: 655, protein_g: 38, carbs_g: 78, fat_g: 19, fiber_g: 9 }] };

test('one screen offers all three, and says what a photo costs', () => {
  const base = { onBarcode() {}, onPhoto() {}, onSearch() {}, onClose() {} };
  const r = render(A.SmartCamera, Object.assign({ aiLeft: 7 }, base));
  assert.ok(r.has('Food, label or barcode') && r.has('Search') && r.has('Upload'));
  assert.ok(r.has('A photo uses 1 of your 7 free AI logs. Barcodes are free.'));
  assert.ok(!r.has('Tip:'));
  assert.ok(!render(A.SmartCamera, Object.assign({ aiLeft: null }, base)).has('free AI'), 'no limit, no meter');
  const none = render(A.SmartCamera, Object.assign({ aiLeft: 0 }, base));
  assert.ok(none.has('No free AI logs left this month. Barcodes are still free.') && none.has('Go unlimited'));
  assert.strictEqual(A.snapAllowance(1), 'A photo uses 1 of your 1 free AI log. Barcodes are free.');
});

test('a label is told from a meal by the one reply', () => {
  assert.strictEqual(A.isLabelRead(LABEL), true);
  assert.strictEqual(A.isLabelRead(Object.assign({}, LABEL, { kind: undefined })), true);
  assert.strictEqual(A.isLabelRead(MEAL), false);
  assert.strictEqual(A.isLabelRead({ items: [], kcal: 0 }), false);
  assert.strictEqual(A.isLabelRead(null), false);
  const p = A.parsedFromLabel(LABEL, 'Read.');
  assert.strictEqual(p.source, 'label'); assert.strictEqual(p.perServing.kcal, 180); assert.strictEqual(p.fiberUnknown, false);
});

test('the call is still filed as a meal: the label rules do not carry the label signature', () => {
  const rule = evalIn('SNAP_LABEL_RULE');
  assert.ok(!rule.includes('Read this nutrition label'));
  assert.ok(rule.includes('Return ONLY') && rule.includes('per_100g'));
  assert.ok(readFileSync(path.join(__dirname, '../supabase/functions/ai-proxy/index.ts'), 'utf8').includes("p.includes('UK nutrition estimator')"));
});

for (const [name, reply, want] of [
  ['a plate opens on its estimate', () => MEAL, 'Add 655 kcal'],
  ['a label opens on its printed figures', () => LABEL, 'Read straight from your nutrition label'],
  ['neither is said plainly, with the photo kept', () => ({ items: [], kcal: 0 }), 'see any food or a label'],
  ['a failed read keeps the photo to try again', () => { throw new TypeError('Failed to fetch'); }, 'Check your connection'],
]) test('one photo is one AI call: ' + name, async () => {
  const real = A.claudeVision, cam = A.SmartCamera, url = A.URL.createObjectURL; let calls = 0, snap;
  A.claudeVision = async () => { calls++; return reply(); };
  A.SmartCamera = (p) => { snap = p.onPhoto; return null; };
  A.URL.createObjectURL = () => 'blob:x';
  let r;
  try {
    r = mount(A.PhotoTab, { db: A.Store.migrate({ foods: [], log_entries: [], profile: {} }), autoSnap: true, onPick() {}, onAddItems() {}, onExit() {}, onSearch() {} });
    await React.act(async () => { snap({ name: 'snap.jpg' }); });
    await settle();
    assert.ok(r.has(want), r.text.slice(0, 300));
    assert.strictEqual(calls, 1);
  } finally { if (r) r.unmount(); A.claudeVision = real; A.SmartCamera = cam; A.URL.createObjectURL = url; }
});

test('the button opens on click, never on pointerup, so the same tap cannot shut the sheet', () => {
  let n = 0;
  const r = mount(A.SnapTalkButton, { onSnap: () => { n++; }, buddy: { name: 'Mongo' } });
  try {
    const b = r.host.querySelector('.ms-fab');
    const fire = (t) => React.act(() => { b.dispatchEvent(new A.MouseEvent(t, { bubbles: true })); });
    fire('pointerdown'); fire('pointerup');
    assert.strictEqual(n, 0);
    fire('click');
    assert.strictEqual(n, 1);
  } finally { r.unmount(); }
});

test('holding and saying nothing opens the camera once, whether or not a click follows', async () => {
  const wait = (ms) => React.act(async () => { await new Promise(r => setTimeout(r, ms)); });
  A.SpeechRecognition = class { start() {} stop() {} };
  try {
    for (const click of [false, true]) {
      let n = 0;
      const r = mount(A.SnapTalkButton, { onSnap: () => { n++; }, buddy: { name: 'Mongo' } });
      try {
        const b = r.host.querySelector('.ms-fab');
        const fire = (t) => React.act(() => { b.dispatchEvent(new A.MouseEvent(t, { bubbles: true })); });
        fire('pointerdown'); await wait(400);
        assert.ok(r.has('Mongo is listening'));
        fire('pointerup'); if (click) fire('click');
        await wait(420);
        assert.strictEqual(n, 1);
      } finally { r.unmount(); }
    }
  } finally { delete A.SpeechRecognition; }
});
