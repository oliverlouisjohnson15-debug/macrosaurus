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
  assert.ok(r.has('Show me your food, a label or a barcode.') && r.has('Search') && r.has('Upload'));
  assert.ok(r.has('7 free AI logs left. Barcodes are free.'));
  assert.ok(!r.has('Tip:'));
  assert.ok(!render(A.SmartCamera, Object.assign({ aiLeft: null }, base)).has('free AI'), 'no limit, no meter');
  const none = render(A.SmartCamera, Object.assign({ aiLeft: 0 }, base));
  assert.ok(none.has('Barcodes are still free. Photos come back on the 1st.') && none.has('Go unlimited'));
  assert.ok(render(A.SmartCamera, Object.assign({ aiLeft: 1 }, base)).has('1 free AI log left.'));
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

test('every camera is the one screen, saying its own line', () => {
  const f = () => {};
  const cams = [
    [A.LiveScanner, { onFound: f, onLabel: f, onSearch: f }, 'Scan a barcode', 'Fill the frame with the barcode.', 'Read the barcode now'],
    [A.LabelScanner, { onCapture: f, aiLeft: 3 }, 'Scan a label', 'Fit the whole table in.', 'Take photo'],
    [A.MealCamera, { onFiles: f, aiLeft: 3 }, 'Your meal', 'Fit the whole plate in.', 'Take photo'],
    [A.MealCamera, { onFiles: f, aiLeft: 3, title: 'Your fridge', line: 'Open wide! A shelf or two is plenty.' }, 'Your fridge', 'Open wide!', 'Take photo'],
  ];
  for (const [C, props, title, line, shutter] of cams) {
    const r = render(C, Object.assign({ onClose: f }, props));
    assert.ok(r.html.includes('role="dialog"') && r.html.includes('aria-label="' + title + '"'), title);
    assert.ok(r.has(line), line);
    assert.ok(r.html.includes('aria-label="' + shutter + '"') && r.html.includes('aria-label="Close camera"'));
  }
  assert.ok(render(A.LiveScanner, cams[0][1]).has('Scan label'));
  assert.ok(!render(A.LabelScanner, cams[1][1]).has('Barcodes are free'), 'only a camera that reads barcodes says so');
});

test('while it reads, the only control is Cancel, and cancelling drops the late answer', async () => {
  const r = render(A.SmartCamera, { onBarcode() {}, onPhoto() {}, onSearch() {}, onClose() {}, aiLeft: 5, reading: 'Let me have a look\u2026', onCancelRead() {} });
  assert.ok(r.has('Let me have a look') && r.has('Cancel') && !r.has('Search') && !r.html.includes('Take photo'));
  const real = A.claudeVision, cam = A.SmartCamera; let cur, done;
  A.claudeVision = () => new Promise(res => { done = res; });
  A.SmartCamera = (p) => { cur = p; return React.createElement('div', null, p.reading ? 'READING' : 'LIVE'); };
  let m;
  try {
    m = mount(A.PhotoTab, { db: A.Store.migrate({ foods: [], log_entries: [], profile: {} }), autoSnap: true, onPick() {}, onAddItems() {}, onExit() {}, onSearch() {} });
    await React.act(async () => { cur.onPhoto({ name: 'snap.jpg' }); });
    assert.ok(m.has('READING'));
    await React.act(async () => { cur.onCancelRead(); });
    assert.ok(m.has('LIVE'));
    await React.act(async () => { done(MEAL); });
    await settle();
    assert.ok(m.has('LIVE') && !m.has('Add 655 kcal'));
  } finally { if (m) m.unmount(); A.claudeVision = real; A.SmartCamera = cam; }
});

test('the gold corners land on the barcode, however the video is cropped', () => {
  // A 1000x1000 frame in a 400x500 view: scaled by half, 50 px cut from each side.
  assert.deepStrictEqual(Object.assign({}, A.codeBox({ x: 400, y: 400, width: 200, height: 100 }, 1000, 1000, 400, 500)), { left: 136, top: 186, width: 128, height: 78 });
  assert.strictEqual(A.codeBox(null, 1000, 1000, 400, 500), null);
});
