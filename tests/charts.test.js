'use strict';
// design-plans/45-charts: every chart is a question, its answer, a priced control, the plot, and a
// readout strip at the foot that says what the chart means until you tap, then reads the point.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount } = require('./helpers/app.js');

const A = app();
const S = A.Store;
const today = S.todayISO();
const sh = (n) => A.shiftISO(today, n);
const MEALS = [{ id: 'm_1', user_id: 'u', name: 'Breakfast', sort_order: 0 }];
let n = 0;
const ent = (date, kcal, protein) => ({ id: 'e' + (n++), user_id: 'u', date, meal_id: 'm_1', name: 'Food', qty_label: '1', source: 'manual',
  // Consistent macros: the app derives a day's kcal from them (Atwater, fibre at 2), so they must add up.
  computed_macros: { kcal, protein, carbs: (kcal - 4 * protein - 9 * 50 - 2 * 5) / 4, fat: 50, fiber: 5 } });
function account(extra) {
  return S.migrate(Object.assign({
    meal_templates: MEALS,
    profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 84, weight_unit: 'kg', activityLevel: 'moderate', goalType: 'cut', rateKgPerWeek: 0.5 },
    targets: [{ id: 't1', user_id: 'u', effective_date: sh(-60), kcal: 2200, protein_g: 160, carbs_g: 220, fat_g: 70 }],
    log_entries: [ent(sh(-6), 2100, 170), ent(sh(-5), 2500, 120), ent(sh(-3), 1900, 165), ent(sh(-1), 2300, 150), ent(today, 900, 60)],
  }, extra || {}));
}

test('intakeSeries: unlogged days are gaps, today is live, and the average leaves both out', () => {
  const w = A.intakeSeries(account(), 'week', today);
  assert.strictEqual(w.bars.length, 7);
  assert.strictEqual(w.bars[2].kcal, null, 'a day with nothing logged is a gap, not a zero');
  assert.strictEqual(w.bars[6].live, true);
  assert.strictEqual(w.avg, Math.round((2100 + 2500 + 1900 + 2300) / 4));
  assert.strictEqual(w.logged, 4);
  assert.strictEqual(w.hits, 2, 'protein hit on the 170 g and 165 g days');
  assert.strictEqual(w.bars[0].target, 2200);
});

test('intakeSeries: four weeks average each week over its logged days', () => {
  const extra = [ent(sh(-20), 2000, 160), ent(sh(-19), 2400, 100)];
  const db = account(); db.log_entries.push(...extra);
  const m = A.intakeSeries(db, 'month', today);
  assert.strictEqual(m.bars.length, 4);
  assert.strictEqual(m.bars[3].logged, 4, 'this week, today left out');
  const w3 = m.bars.find(b => b.logged === 2);
  assert.strictEqual(w3.kcal, 2200);
  assert.strictEqual(w3.hits, 1);
});

test('IntakeChart: answers in words, prices both views, and reads a tapped day in the strip', () => {
  const r = mount(A.IntakeChart, { db: account() });
  try {
    assert.ok(r.has('Am I eating to plan?'));
    assert.ok(r.has('Protein hit on 2 of 4 days'), r.text);
    const radios = Array.from(r.host.querySelectorAll('[role="radio"]'));
    assert.ok(/^This week, 2,200 kcal a day$/.test(radios[0].getAttribute('aria-label')), radios[0].getAttribute('aria-label'));
    assert.strictEqual(radios[1].getAttribute('aria-disabled'), 'true', 'four weeks with no earlier days adds nothing');
    const bars = Array.from(r.host.querySelectorAll('button[aria-pressed]'));
    assert.strictEqual(bars.length, 7);
    assert.ok(/nothing logged/.test(bars[2].getAttribute('aria-label')));
    r.clickEl(bars[1]);
    const strip = r.host.querySelector('.ms-chart-strip').textContent;
    assert.ok(/2,500/.test(strip) && /300 over that day’s 2,200/.test(strip) && /Protein 120 of 160 g\./.test(strip), strip);
    r.clickEl(bars[6]);
    assert.ok(/Still going: 1,300 left of 2,200/.test(r.host.querySelector('.ms-chart-strip').textContent));
  } finally { r.unmount(); }
});

test('IntakeChart: nothing to show with under two logged days', () => {
  const db = account(); db.log_entries = [ent(sh(-1), 2000, 100)];
  const r = mount(A.IntakeChart, { db });
  try { assert.strictEqual(r.text, ''); } finally { r.unmount(); }
});

test('LineChart: the readout is a strip under the plot, with what changed since', () => {
  const pts = [0, 1, 2, 3].map(i => ({ date: sh(-6 + i * 2), value: 84 - i * 0.4 }));
  const r = mount(A.LineChart, { points: pts, trend: pts, color: 'var(--weight)', decimals: 1, unitLabel: 'kg' });
  try {
    const svg = r.host.querySelector('svg[role="img"]');
    assert.ok(svg && svg.getAttribute('tabindex') === '0', 'the chart takes focus for the arrow keys');
    assert.ok(/Tap or drag/.test(r.host.querySelector('.ms-chart-strip').textContent));
    const { act } = require('react');
    act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    const strip = r.host.querySelector('.ms-chart-strip').textContent;
    assert.ok(/Thu|Fri|Sat|Sun|Mon|Tue|Wed/.test(strip) && /83\.2/.test(strip) && /−0\.4 kg since then\./.test(strip), strip);
    assert.ok(!r.host.querySelector('svg rect[height="44"], svg rect[height="30"]'), 'no floating tooltip box inside the plot');
  } finally { r.unmount(); }
});
