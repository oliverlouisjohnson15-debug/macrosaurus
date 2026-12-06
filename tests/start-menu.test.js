// DESIGN.md Shape, "Start menu" (design-plans/46): a group of choices is one window. One tap always
// does something. A line with a peek expands in place (one at a time, aria-expanded) and ends on one
// "Open X ›" button; a line without one opens at once. Each line's detail sits under its own title,
// and there is no strip at the foot any more.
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

test('Start menu: a line without a peek opens on the first tap, finger or keyboard', () => {
  const { r, calls } = setup();
  try {
    const s = checkins(r);
    const weigh = lines(s).find(b => /Weigh-ins/.test(b.textContent));
    assert.strictEqual(weigh.getAttribute('aria-expanded'), null, 'a plain line is not a disclosure');
    finger(r, weigh);
    assert.strictEqual(calls.weigh, 1, 'one tap opens it');
  } finally { r.unmount(); }
});

test('Start menu: each line shows its detail under its own title, and there is no foot strip', () => {
  const { r } = setup();
  try {
    const s = checkins(r);
    const weigh = lines(s).find(b => /Weigh-ins/.test(b.textContent));
    assert.ok(/last 7 days/.test(weigh.querySelector('.ms-mline-d').textContent), weigh.textContent);
    assert.strictEqual(r.host.querySelector('.ms-menu-strip'), null);
  } finally { r.unmount(); }
});

/* A menu of lines with peeks, built from the real parts. */
function peekMenu() {
  const opened = [];
  const h = React.createElement;
  const Menu = () => h(A.Section, { menu: true, title: 'Today' },
    h(A.Row, { title: 'Training', sub: 'Legs A · Monday', onClick: () => opened.push('train'),
      peek: h(A.Peek, { facts: [['Next', 'Legs A · Monday']], action: { label: 'Start Legs A ›', onClick: () => opened.push('start') } }) }),
    h(A.Row, { title: 'Recovery', sub: 'Slept 82', onClick: () => opened.push('recovery'), peek: h(A.Peek, { facts: [['Readiness', '71 / 100']] }) }),
    h(A.Row, { title: 'Settings', sub: 'Units and more', onClick: () => opened.push('settings') }));
  const r = mount(Menu, {});
  return { r, opened, line: (t) => lines(r.host).find(b => b.textContent.startsWith(t)) };
}

test('Start menu: a line with a peek expands in place, one at a time, without opening', () => {
  const { r, opened, line } = peekMenu();
  try {
    const tr = line('Training'), rec = line('Recovery');
    assert.strictEqual(tr.getAttribute('aria-expanded'), 'false', 'starts closed');
    assert.ok(!/Next/.test(r.text), 'the peek is not drawn while closed');
    finger(r, tr);
    assert.strictEqual(tr.getAttribute('aria-expanded'), 'true');
    assert.ok(r.has('Legs A · Monday') && r.has('Open Training'), r.text);
    assert.deepStrictEqual(opened, [], 'expanding opens nothing');
    finger(r, rec);
    assert.strictEqual(tr.getAttribute('aria-expanded'), 'false', 'opening another closes the first');
    assert.strictEqual(rec.getAttribute('aria-expanded'), 'true');
    finger(r, rec);
    assert.strictEqual(rec.getAttribute('aria-expanded'), 'false', 'a second tap closes it');
  } finally { r.unmount(); }
});

test('Start menu: the open line ends on Open X, and its quick action does its own thing', () => {
  const { r, opened, line } = peekMenu();
  try {
    finger(r, line('Training'));
    r.click('Start Legs A');
    r.click('Open Training');
    finger(r, line('Settings'));
    assert.deepStrictEqual(opened, ['start', 'train', 'settings']);
  } finally { r.unmount(); }
});

test('Start menu: an expanding line points at its panel for screen readers', () => {
  const { r, line } = peekMenu();
  try {
    const tr = line('Training');
    const panel = r.doc.getElementById(tr.getAttribute('aria-controls'));
    assert.ok(panel, 'aria-controls names a real panel');
    assert.ok(panel.hidden, 'and it is hidden while closed');
  } finally { r.unmount(); }
});
