// DESIGN.md Shape, "Start menu": a group of choices is one window with a ▶ cursor and a description
// strip at its foot. A finger's first tap moves the cursor, a tap on the highlighted line opens it,
// and a keyboard press (or any click with detail 0) opens at once.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, React } = require('./helpers/app.js');

const A = app();
const today = A.Store.todayISO();
const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function account() {
  return A.Store.migrate({
    profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 84, weight_unit: 'kg', activityLevel: 'moderate', goalType: 'cut', rateKgPerWeek: 0.5, checkinDay: 1 },
    targets: [{ id: 't1', user_id: 'u', effective_date: shift(today, -30), kcal: 2236, protein_g: 170, carbs_g: 230, fat_g: 70 }],
    weight_entries: [0, 1, 2, 3].map(i => ({ id: 'w' + i, date: shift(today, -i * 2), scale_weight: 84 - i * 0.2 })),
    checkins: [{ date: shift(today, -5), weightKg: 84, onTrack: true, adhered: true, days: 7, weeklyChangeKg: -0.5, deltaKcal: 0 }],
    last_checkin: shift(today, -5),
  });
}

function checkins(r) {
  const s = Array.from(r.host.querySelectorAll('section.ms-menu')).find(x => (x.querySelector('h2') || {}).textContent === 'Check-ins');
  assert.ok(s, 'no Check-ins menu window: ' + r.text.slice(0, 300));
  return s;
}
const lines = (s) => Array.from(s.querySelectorAll('.ms-mline-b'));
const strip = (s) => s.querySelector('.ms-menu-strip').textContent;
const finger = (r, el) => { React.act(() => { el.dispatchEvent(new A.MouseEvent('click', { bubbles: true, detail: 1 })); }); };

function setup() {
  const db = account();
  const r = mount(A.Goals, { db, update: (fn) => fn(db), showToast() {}, onCheckIn() {}, onWeigh() {}, onOpenSetting() {} });
  // Weigh-ins opens its log in a sheet.
  const calls = { get weigh() { return r.doc.querySelectorAll('.sheet-panel').length; } };
  return { r, calls };
}

test('Start menu: every group on Progress is a window with no more than four lines', () => {
  const { r } = setup();
  try {
    const wins = Array.from(r.host.querySelectorAll('section.ms-menu'));
    const titles = wins.map(w => w.querySelector('h2').textContent);
    for (const t of ['Your plan', 'Check-ins', 'More']) assert.ok(titles.includes(t), JSON.stringify(titles));
    for (const w of wins) assert.ok(lines(w).length >= 1 && lines(w).length <= 4, w.querySelector('h2').textContent + ': ' + lines(w).length);
  } finally { r.unmount(); }
});

test('Start menu: the first line starts highlighted and the strip explains it', () => {
  const { r } = setup();
  try {
    const s = checkins(r);
    const on = lines(s).filter(b => b.getAttribute('aria-current') === 'true');
    assert.strictEqual(on.length, 1);
    assert.strictEqual(on[0], lines(s)[0]);
    assert.ok(strip(s).length > 0, 'strip is empty');
  } finally { r.unmount(); }
});

test('Start menu: a finger tap moves the cursor and the strip, and only a second tap opens', () => {
  const { r, calls } = setup();
  try {
    const s = checkins(r);
    const weigh = lines(s).find(b => /Weigh-ins/.test(b.textContent));
    finger(r, weigh);
    assert.strictEqual(calls.weigh, 0, 'the first tap should only select');
    assert.strictEqual(weigh.getAttribute('aria-current'), 'true');
    assert.ok(/last 7 days/.test(strip(s)), strip(s));
    finger(r, weigh);
    assert.strictEqual(calls.weigh, 1, 'the second tap opens it');
  } finally { r.unmount(); }
});

test('Start menu: a keyboard press (click with detail 0) opens at once', () => {
  const { r, calls } = setup();
  try {
    r.click('Weigh-ins');
    assert.strictEqual(calls.weigh, 1);
  } finally { r.unmount(); }
});

test('Start menu: unselected lines keep their detail for screen readers', () => {
  const { r } = setup();
  try {
    const s = checkins(r);
    const weigh = lines(s).find(b => /Weigh-ins/.test(b.textContent));
    assert.ok(weigh.querySelector('.ms-sr'), 'no screen-reader detail on an unselected line');
  } finally { r.unmount(); }
});
