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

const liftRows = (vals, id = 'bench') => vals.map((v, i) => ({ exerciseId: id, name: 'Bench press', dateISO: sh(-60 + i * 7), sets: 4, tonnage: 2000 + i * 100,
  e1rm: v, idx: v, topWeight: v - 15, topReps: 6, bw: false }));
const fmt1 = v => String(Math.round(v * 10) / 10);

test('LiftChart: a fitted line, the best in gold, and the strip reads a session with what changed since', () => {
  const hist = liftRows([80, 86, 90, 88, 84]);
  const r = mount(A.LiftChart, { hist, exerciseId: 'bench', measure: 'e1rm', fmt: fmt1, unit: 'kg', readSet: h => 'Top set ' + h.topWeight + 'kg × ' + h.topReps + '.' });
  try {
    const svg = r.host.querySelector('svg[role="img"]');
    const gold = [...svg.querySelectorAll('rect')].filter(x => x.getAttribute('fill') === 'var(--accent)');
    assert.strictEqual(gold.length, 1, 'one gold mark: the best session');
    assert.ok(!/^0$/.test(svg.querySelector('text').textContent), 'the axis is fitted, not from zero');
    assert.ok(/gold square is your best/.test(r.host.querySelector('.ms-chart-strip').textContent));
    const { act } = require('react');
    const key = () => act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    key(); key(); key(); // latest, then two back: the 90 kg best
    let strip = r.host.querySelector('.ms-chart-strip').textContent;
    assert.ok(/90/.test(strip) && /Top set 75kg × 6\./.test(strip) && /Your best so far\./.test(strip), strip);
    key();
    strip = r.host.querySelector('.ms-chart-strip').textContent;
    assert.ok(/−2 kg since then\./.test(strip), strip);
  } finally { r.unmount(); }
});

test('LiftChart: sessions on an earlier movement are grey, off the line, and say so', () => {
  const hist = liftRows([70, 72], 'old').map(h => Object.assign(h, { name: 'Machine press' })).concat(liftRows([80, 82]).slice(0, 2).map((h, i) => Object.assign(h, { dateISO: sh(-10 + i) })));
  const r = mount(A.LiftChart, { hist, exerciseId: 'bench', measure: 'e1rm', fmt: fmt1, unit: 'kg', readSet: () => '' });
  try {
    assert.ok(/grey ones were machine press/.test(r.host.querySelector('.ms-chart-strip').textContent));
    const { act } = require('react');
    const svg = r.host.querySelector('svg[role="img"]');
    act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); });
    for (let i = 0; i < 4; i++) act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    assert.ok(/On machine press, so not on the line\./.test(r.host.querySelector('.ms-chart-strip').textContent));
  } finally { r.unmount(); }
});

test('usualBand: the middle half of 4 weeks, and nothing under 7 days', () => {
  assert.strictEqual(A.usualBand([1, 2, 3, 4, 5, 6]), null);
  const b = A.usualBand([null, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.strictEqual(b.n, 9, 'gaps and zeros are not days');
  assert.strictEqual(b.lo, 3); assert.strictEqual(b.hi, 7);
});

test('DayBars: every day is a button that reads out in the strip, against your goal and your usual', () => {
  const items = [0.2, null, 0.6, 0.9].map((f, i) => ({ date: sh(-3 + i), dow: 'MTWT'[i], last: i === 3, fill: f, fig: f == null ? null : String(f * 10000), unit: 'steps', note: f == null ? null : 'Note ' + i + '.' }));
  const r = mount(A.DayBars, { items, color: 'var(--good)', goalFill: 0.8, goalName: 'step goal', usual: { lo: 0.5, hi: 0.7 } });
  try {
    const strip = () => r.host.querySelector('.ms-chart-strip').textContent;
    assert.ok(/dashed line is your step goal/.test(strip()) && /shaded band is your usual/.test(strip()), strip());
    const btns = [...r.host.querySelectorAll('button[aria-pressed]')];
    assert.strictEqual(btns.length, 4);
    assert.strictEqual(btns[1].getAttribute('aria-label'), 'T, nothing logged');
    assert.strictEqual(btns[0].getAttribute('aria-label'), 'M, 2000 steps');
    r.clickEl(btns[0]);
    assert.ok(/2000/.test(strip()) && /Note 0\./.test(strip()) && /Below your usual\./.test(strip()), strip());
    assert.strictEqual(btns[0].getAttribute('aria-pressed'), 'true');
    r.clickEl(btns[1]);
    assert.ok(/Nothing logged that day\./.test(strip()));
    r.clickEl(btns[2]);
    assert.ok(/Within your usual\./.test(strip()));
  } finally { r.unmount(); }
});

// After Renpho (the user's reference): 3M plots weeks and 1Y months, the line's ends carry their
// figures, you step back a period at a time, and four tiles sit under the plot.
const yearOfWeighIns = () => {
  const rows = [];
  for (let ago = 364; ago >= 0; ago -= 2) rows.push({ id: 'w' + ago, user_id: 'u', date: sh(-ago), scale_weight: +(92 - (364 - ago) * 0.025).toFixed(1) });
  return rows;
};

test('bucketPoints: a week or a month becomes one averaged point on its last weigh-in', () => {
  const pts = [0, 1, 2, 7, 8].map(i => ({ date: A.shiftISO('2026-11-02', i), value: 80 + i }));  // 2 Nov is a Monday
  const wk = A.bucketPoints(pts, null, 'week');
  assert.strictEqual(wk.length, 2);
  assert.strictEqual(wk[0].value, 81); assert.strictEqual(wk[0].n, 3); assert.strictEqual(wk[0].date, '2026-11-04'); assert.strictEqual(wk[0].key, '2026-11-02');
  assert.strictEqual(wk[1].value, 87.5);
  assert.strictEqual(A.bucketPoints(pts, null, 'month').length, 1);
  assert.deepStrictEqual([...A.niceTicks(82.1, 89.7, 4).ticks], [84, 86, 88]);
});

test('LineChart by month: the ends are labelled, and a tap reads the month', () => {
  const pts = Array.from({ length: 120 }, (_, i) => ({ date: A.shiftISO('2026-08-01', i), value: 90 - i * 0.05 }));
  const r = mount(A.LineChart, { points: pts, trend: pts, color: 'var(--weight)', decimals: 1, unitLabel: 'kg', bucket: 'month' });
  try {
    const svg = r.host.querySelector('svg[role="img"]');
    assert.strictEqual(svg.querySelectorAll('rect[fill="var(--card)"]').length, 4, 'four months, four squares');
    const labels = [...svg.querySelectorAll('text[font-weight="700"]')].map(t => t.textContent);
    assert.deepStrictEqual(labels.slice(0, 2), ['89.3', '84.7'], 'August and November averages, on the line');
    assert.ok(/Each square is a month's average/.test(r.host.querySelector('.ms-chart-strip').textContent));
    const { act } = require('react');
    act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    act(() => { svg.dispatchEvent(new A.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    const strip = r.host.querySelector('.ms-chart-strip').textContent;
    assert.ok(/October 2026/.test(strip) && /kg average/.test(strip) && /31 weigh-ins\./.test(strip) && /−1\.[45] kg since then\./.test(strip), strip);
  } finally { r.unmount(); }
});

test('Progress: step back a whole period, and the tiles give pace, change, high and low', () => {
  const db = account({ weight_entries: yearOfWeighIns() });
  const r = mount(A.ProgressHero, { db });
  try {
    const before = () => r.host.querySelector('button[aria-label="The 3 months before"]');
    const after = () => r.host.querySelector('button[aria-label="The next 3 months"]');
    assert.ok(before() && !before().disabled && after().disabled, "today's period: back, not forward");
    assert.ok(r.has('past 3 months'));
    assert.ok(r.host.querySelector('[aria-label^="Highest, "]') && r.host.querySelector('[aria-label^="Lowest, "]'));
    const low = r.host.querySelector('[aria-label^="Lowest, "]').getAttribute('aria-label');
    r.clickEl(before());
    assert.ok(!r.has('past 3 months') && / – /.test(r.text), 'the header names the dates');
    assert.ok(!after().disabled);
    assert.notStrictEqual(r.host.querySelector('[aria-label^="Lowest, "]').getAttribute('aria-label'), low, 'the tiles follow the period');
    r.clickEl(r.host.querySelector('[role="radio"]'));      // a new range starts at today again
    assert.ok(r.has('past week'));
  } finally { r.unmount(); }
});
