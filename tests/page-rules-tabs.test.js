// design-plans/44-tab-roots: the four tab roots against DESIGN.md Page rules and the content budget.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount } = require('./helpers/app.js');

const A = app();
const today = A.Store.todayISO();
const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function account() {
  const db = A.Store.migrate({
    profile: { sex: 'male', age: 32, heightCm: 178, weightKg: 84, weight_unit: 'kg', activityLevel: 'moderate', goalType: 'cut', rateKgPerWeek: 0.5, checkinDay: 1 },
    targets: [{ id: 't1', user_id: 'u', effective_date: shift(today, -30), kcal: 2236, protein_g: 170, carbs_g: 230, fat_g: 70 }],
    weight_entries: [0, 1, 2, 3].map(i => ({ id: 'w' + i, date: shift(today, -i * 2), scale_weight: 84 - i * 0.2 })),
    checkins: [{ date: shift(today, -5), weightKg: 84, onTrack: true, adhered: true, days: 7, weeklyChangeKg: -0.5, deltaKcal: 0 }],
    last_checkin: shift(today, -5),
  });
  return db;
}

function progress(db, opened) {
  return mount(A.Goals, { db, update: (fn) => fn(db), showToast() {}, onCheckIn() {}, onWeigh() {}, onOpenSetting: (k) => opened.push(k) });
}

test('Progress: three sections, none over four rows (content budget)', () => {
  const r = progress(account(), []);
  try {
    const sections = Array.from(r.host.querySelectorAll('section'));
    const titled = sections.map(s => ({ t: (s.querySelector('h2') || {}).textContent, n: s.querySelectorAll('.ms-rows > *, .ms-menu-lines > *').length })).filter(x => x.t);
    for (const t of ['Your plan', 'Check-ins', 'More']) assert.ok(titled.some(x => x.t === t), 'missing section ' + t + ': ' + JSON.stringify(titled));
    for (const x of titled) assert.ok(x.n <= 4, x.t + ' has ' + x.n + ' rows, budget is 4');
  } finally { r.unmount(); }
});

test('Progress: the check-in schedule is the section link, not a row repeating the rows under it', () => {
  const opened = [];
  const r = progress(account(), opened);
  try {
    assert.ok(!r.has('Check-ins & weigh-ins'), 'the schedule row should be gone: ' + r.text.slice(0, 400));
    r.click('Schedule');
    assert.deepStrictEqual(opened, ['checkins']);
  } finally { r.unmount(); }
});

test('Progress: the macros row groups its thousands like every other kcal figure', () => {
  const r = progress(account(), []);
  try { assert.ok(r.has('2,236 kcal'), r.text.slice(0, 600)); } finally { r.unmount(); }
});

test('Today: the hero speaks its value, and fibre reads "to go" as it does on Food', () => {
  const et = { eff: { kcal: 2236, protein_g: 170, carbs_g: 230, fat_g: 70 } };
  const tot = { kcal: 1135, protein: 114, carbs: 123, fat: 22, fiber: 20 };
  const r = mount(A.TodayHero, { et, tot, onDetails() {} });
  try {
    const btn = r.host.querySelector('button');
    assert.strictEqual(btn.getAttribute('aria-label'), '1,101 kcal left. Open today in detail');
    assert.ok(r.has('g to go'), r.text);
  } finally { r.unmount(); }
});

test('Today: tapping a macro opens it in place, with where most of it came from and one way to log', () => {
  const et = { eff: { kcal: 2236, protein_g: 170, carbs_g: 230, fat_g: 70 } };
  const tot = { kcal: 1135, protein: 114, carbs: 123, fat: 22, fiber: 20 };
  const entries = [
    { name: 'Porridge', computed_macros: { protein: 20, carbs: 60, fat: 8, fiber: 7 } },
    { name: 'Chicken & rice bowl', computed_macros: { protein: 48, carbs: 50, fat: 13, fiber: 3 } },
  ];
  let logged = 0;
  const r = mount(A.TodayHero, { et, tot, entries, onDetails() {}, onLog: () => { logged++; } });
  try {
    assert.ok(!r.has('Most from'), 'nothing is open until a macro is tapped');
    const pro = Array.from(r.host.querySelectorAll('button')).find(b => /^Protein, 56 g left/.test(b.getAttribute('aria-label') || ''));
    assert.ok(pro, 'the protein column is its own button');
    r.clickEl(pro);
    assert.strictEqual(pro.getAttribute('aria-expanded'), 'true');
    assert.ok(r.has('114 of 170 g protein'), r.text);
    assert.ok(r.has('Most from Chicken & rice bowl, 48 g.'), r.text);
    r.click('Log food');
    assert.strictEqual(logged, 1);
    r.clickEl(pro);
    assert.ok(!r.has('Most from'), 'a second tap closes it');
    const fib = Array.from(r.host.querySelectorAll('button')).find(b => /^Fibre/.test(b.getAttribute('aria-label') || ''));
    r.clickEl(fib);
    assert.ok(r.has('a floor to reach, not a limit'), r.text);
    assert.ok(r.has('Most from Porridge, 7 g.'), r.text);
  } finally { r.unmount(); }
});

test('Progress: each range is priced by the trend over it, and one past the first weigh-in is dimmed', () => {
  const db = account(); // weigh-ins over the last 6 days, 83.4 up to 84.0
  const pr = A.rangePrices(db, today);
  // 45-charts: the ranges are 1W 1M 3M 1Y All (after Renpho), so six days of weigh-ins fill 1W.
  assert.strictEqual(pr[7].kg, pr[90].kg);
  assert.ok(pr[7].kg > 0, JSON.stringify(pr));
  assert.strictEqual(pr[7].same, false);
  for (const k of [30, 90, 365, 'all']) assert.strictEqual(pr[k].same, true, k + ' adds nothing past 1W');
  const r = mount(A.ProgressHero, { db });
  try {
    const radios = Array.from(r.host.querySelectorAll('[role="radio"]'));
    const by = (l) => radios.find(b => b.textContent.startsWith(l));
    assert.ok(/\+0\.\d/.test(by('1W').textContent), by('1W').textContent);
    assert.strictEqual(by('1Y').getAttribute('aria-disabled'), 'true');
    assert.ok(/the same as a shorter range/.test(by('1Y').getAttribute('aria-label')));
    assert.strictEqual(by('3M').getAttribute('aria-disabled'), null, 'the chosen range is never dimmed');
    assert.ok(r.has('show nothing more yet'), r.text);
    r.clickEl(by('1Y'));
    assert.strictEqual(by('1Y').getAttribute('aria-checked'), 'false', 'a dimmed range does not take the tap');
  } finally { r.unmount(); }
});
