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

/* ---- barcodes: soonest answer first, a limit on the wait, and the label when nobody knows ---- */
const CODE = '5000157024671';
async function scanWith({ db, fetch, supa, auto = 'autoSnap', calls, picks = [] }, then) {
  const real = { f: A.fetch, s: A.SmartCamera, l: A.LiveScanner, b: A.LabelScanner, v: A.claudeVision, st: A.setTimeout };
  const cam = {}; let m;
  const stand = (name) => (p) => { cam.now = name; cam.p = p; return React.createElement('div', null, 'CAM ' + name + ' ' + (p.reading || (p.ask && p.ask.line) || p.note || '')); };
  A.SmartCamera = stand('smart'); A.LiveScanner = stand('scan'); A.LabelScanner = stand('label');
  A.fetch = (...a) => { if (calls) calls.push(a[0]); return fetch(...a); };
  A.claudeVision = async () => LABEL;
  try {
    m = mount(A.PhotoTab, { db: A.Store.migrate(Object.assign({ foods: [], log_entries: [], profile: {} }, db)), [auto]: true, onPick: (i) => picks.push(i), onAddItems() {}, onExit() {}, onSearch() {} });
    await settle();
    await then(m, cam);
  } finally { if (m) m.unmount(); Object.assign(A, { fetch: real.f, SmartCamera: real.s, LiveScanner: real.l, LabelScanner: real.b, claudeVision: real.v, setTimeout: real.st }); }
}
const read = (cam) => React.act(async () => { cam.p.onBarcode ? cam.p.onBarcode(CODE) : cam.p.onFound(CODE); await new Promise(r => setTimeout(r, 20)); });
const missing = async () => ({ ok: false, status: 404, json: async () => ({ status: 0 }) });

test('a product you saved opens at once, without asking anyone', async () => {
  const calls = [];
  const foods = [{ id: 'f1', name: 'My beans', corrected: true, barcode: CODE, saved_kind: 'per100', saved_base: { kcal: 81, protein: 5, carbs: 13, fat: 0.4, fiber: 4 }, macros: {} }];
  await scanWith({ db: { foods }, calls, fetch: () => Promise.reject(new Error('offline')) }, async (m, cam) => {
    await read(cam);
    assert.ok(m.has('Using the values you saved for this product.') && calls.length === 0);
  });
});

test('an unknown barcode asks for the label, and keeps what it reads under that barcode', async () => {
  const picks = [];
  await scanWith({ fetch: missing, picks }, async (m, cam) => {
    await read(cam);
    assert.ok(m.has('CAM smart I don\u2019t know this one. Show me the label.'));
    assert.strictEqual(cam.p.ignore, CODE, 'the same packet is not looked up again');
    await React.act(async () => { cam.p.onPhoto({ name: 'snap.jpg' }); }); await settle();
    m.click('Add 180 kcal');
    assert.strictEqual(picks[0].barcode, CODE); assert.strictEqual(picks[0].keepBarcode, true);
  });
  await scanWith({ fetch: missing, auto: 'autoScan' }, async (m, cam) => {
    await read(cam);
    assert.ok(m.has('CAM label I don\u2019t know this one. Show me the label.'), 'the plain scanner hands over to the label camera');
  });
});

test('a lookup that never answers, or a server that is down, offers another way', async () => {
  for (const f of [() => new Promise(() => {}), async () => ({ ok: false, status: 503, json: async () => ({}) }), () => Promise.reject(new Error('offline'))]) {
    await scanWith({ fetch: f }, async (m, cam) => {
      A.setTimeout = (fn, ms) => setTimeout(fn, ms >= 4000 ? 5 : ms);
      await read(cam);
      assert.ok(m.has('get through'), 'says so');
      assert.deepStrictEqual([cam.p.ask.main.label, cam.p.ask.other.label], ['Try again', 'Scan the label']);
      await React.act(async () => { cam.p.ask.other.onClick(); });
      assert.ok(m.has('CAM smart Show me the label.') && !cam.p.ask);
    });
  }
});

test('the question is asked on the camera, with its answers as the only controls', () => {
  const r = render(A.SmartCamera, { onBarcode() {}, onPhoto() {}, onSearch() {}, onClose() {}, aiLeft: 5, ask: { line: 'No luck.', main: { label: 'Try again', onClick() {} }, other: { label: 'Scan the label', onClick() {} } } });
  assert.ok(r.has('No luck.') && r.has('Try again') && r.has('Scan the label') && !r.html.includes('Take photo'));
});

test('a label kept for a barcode is saved for the person and never shared untouched', () => {
  const src = readFileSync(path.join(__dirname, '../app/src/app.jsx'), 'utf8');
  assert.ok(src.includes('(item.edited || (item.keepBarcode && item.barcode)) && item.baseMacros'));
  assert.ok(src.includes('if (item.edited && !item.keepBarcode && item.baseMacros && item.barcode && supa && session)'));
});

test('2x is offered only where the lens can double what it shows', () => {
  const z = (caps, now) => { const r = A.zoomRange(caps, now); return r && [r.from, r.to]; };
  assert.deepStrictEqual(z({ zoom: { min: 1, max: 8 } }, { zoom: 1 }), [1, 2]);
  assert.deepStrictEqual(z({ zoom: { min: 100, max: 800 } }, { zoom: 100 }), [100, 200]);
  assert.deepStrictEqual(z({ zoom: { min: 0.5, max: 8 } }, {}), [1, 2]);
  assert.strictEqual(z({ zoom: { min: 1, max: 1.5 } }, { zoom: 1 }), null);
  assert.strictEqual(z({}, {}), null);
});

/* ---- when there is no picture ---- */
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
const AND = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) ';
test('a refused camera gets the steps for the browser it was refused in', () => {
  const s = (ua, err = 'blocked', tries = 0, x) => (A.cameraSteps(Object.assign({ ua, touch: 5 }, x), err, tries) || []).join(' ');
  assert.match(s(IOS + 'CriOS/140.0 Mobile/15E148 Safari/604.1'), /search for Chrome\. Turn Camera on/);
  assert.match(s(IOS + 'GSA/380.0 Mobile/15E148 Safari/604.1'), /search for Google\./);
  assert.match(s(IOS + 'Version/18.6 Mobile/15E148 Safari/604.1'), /search for Safari\. Tap Camera and choose Allow/);
  assert.match(s(IOS + 'Mobile/15E148 Instagram 300', 'nocam'), /Open Safari\. Go to macrosaurus\.com/);
  assert.match(s(AND + 'Chrome/140.0 Mobile Safari/537.36'), /beside the web address/);
  assert.match(s(AND + 'Chrome/140.0 Mobile Safari/537.36', 'blocked', 0, { standalone: true }), /Hold the Macrosaurus icon/);
  assert.match(s(IOS + 'CriOS/140.0 Mobile/15E148 Safari/604.1', 'blocked', 1), /Close Macrosaurus fully/, 'a second refusal needs a fresh start');
  assert.strictEqual(s(IOS + 'CriOS/140.0 Mobile/15E148 Safari/604.1', 'failed'), '', 'a camera in use is not a settings problem');
});

test('Try again, or coming back from the settings, asks for the camera again', async () => {
  const had = Object.getOwnPropertyDescriptor(A.navigator, 'mediaDevices'); let asked = 0, name = 'NotAllowedError';
  Object.defineProperty(A.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => { asked++; throw Object.assign(new Error('no'), { name }); } } });
  let r;
  try {
    r = mount(A.LabelScanner, { onCapture() {}, onClose() {}, aiLeft: 3 });
    await settle();
    assert.ok(r.has('how to turn the camera on') && r.has('Upload') && asked === 1);
    await React.act(async () => { r.click('Try again'); }); await settle();
    assert.strictEqual(asked, 2);
    Object.defineProperty(A.document, 'visibilityState', { configurable: true, value: 'visible' });
    name = 'NotReadableError';
    await React.act(async () => { A.document.dispatchEvent(new A.Event('visibilitychange')); }); await settle();
    assert.strictEqual(asked, 3);
    assert.ok(r.has('Another app may be using it') && !r.has('turn the camera on'));
  } finally {
    if (r) r.unmount(); delete A.document.visibilityState;
    if (had) Object.defineProperty(A.navigator, 'mediaDevices', had); else delete A.navigator.mediaDevices;
  }
});
