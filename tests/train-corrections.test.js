'use strict';
/* design-plans/53: what went wrong in a first real week with the logbook, each as it happened. */
const { test } = require('node:test');
const assert = require('node:assert');
const Store = require('../app/store.js');
const { app, mount, accountWith, React } = require('./helpers/app.js');
const S = require('./helpers/session.js');

const A = app();
const T = A.Training;
const today = () => A.Store.todayISO();
const shift = (iso, d) => new Date(Date.parse(iso + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const nameOf = (it) => (T.byId(it.exerciseId) || {}).name;

function setup(o) {
  const block = T.generateBlock({ style: 'minmax', shape: 'minmax6', weeks: 6, daysPerWeek: 5, sessionMinutes: 60 });
  const db = accountWith(block);
  db.training.prefs.restTimer = !!(o && o.rest);
  const session = T.weekSessions(block, 1)[0], items = T.sessionItems(session);
  const rows = (n) => { let k = 0; return items.reduce((a, e) => a.concat(Array.from({ length: e.target.sets }, (_, i) => ({ id: e.id + i, exerciseId: e.exerciseId, itemId: e.id, setIndex: i, type: 'work', weightKg: 40, reps: k < n ? 8 : null, done: k++ < n }))), []); };
  const log = (n, over) => Object.assign({ id: 'L', dateISO: shift(today(), -1), blockId: block.id, sessionId: session.id, name: session.name, startedAt: ago(14), endedAt: null, sets: rows(n) }, over);
  const player = (extra) => mount(A.SessionPlayer, Object.assign({ db, update(fn) { fn(db); }, showToast() {}, sessionId: session.id, blockId: block.id, onExit() {}, onFinish() {} }, extra));
  const home = () => mount(A.TrainHome, { db, update(fn) { fn(db); }, showToast() {}, isPremium: true, onUpgrade() {}, block, onOpen() {}, onFreeform() {}, onResume() {}, go() {} });
  return { block, db, session, items, log, player, home, all: rows(99).length };
}
const short = (s) => s.name.split(' - ')[0];
const line = (ui) => S.slots(ui).length;

test('a plan opened last night and never lifted is still today\'s session, live, with its changes', () => {
  const g = setup({ rest: true });
  g.db.training.logs = [g.log(0)];
  g.db.training.logs[0].sets[0].weightKg = 55;
  assert.equal(T.sessionState(g.db.training.logs[0], today(), Date.now()), 'draft');
  assert.deepEqual(Object.keys(T.completion(g.block, g.db.training.logs, today(), Date.now()).logBySession), [], 'nothing is done');
  let ui = g.home();
  try { assert.ok(ui.has('Start ' + short(g.session)), 'the page offers it, not the one after: ' + ui.text.slice(0, 200)); } finally { ui.unmount(); }
  ui = g.player();
  try {
    assert.ok(!ui.has('Editing'), 'it is being done, not corrected');
    assert.ok(ui.host.querySelector('.lb-stage'), 'the dinosaur is there');
    S.ready(ui);
    assert.equal(+S.weight(ui), 55, 'with what you changed last night');
    S.log(ui, 8);
    assert.ok(ui.host.querySelector('.lb-stage [role=timer]'), 'and the rest clock runs');
  } finally { ui.unmount(); }
  const l = g.db.training.logs;
  assert.equal(l.length, 1, 'one log');
  assert.equal(l[0].dateISO, today(), 'on the day it was lifted');
  assert.ok(Date.now() - Date.parse(l[0].startedAt) < 60000, 'and timed from now');
});

test('left under half way it waits for you; past half way, or days later, it is done', () => {
  const g = setup(), at = (n, over) => T.sessionState(g.log(n, over), today(), Date.now());
  assert.equal(at(2), 'left');
  assert.equal(at(g.all - 1), 'done', 'a forgotten Finish does not hold you back');
  assert.equal(at(2, { dateISO: shift(today(), -4) }), 'done');
  assert.equal(at(2, { endedAt: ago(13) }), 'done', 'finished early is finished');
  assert.equal(at(2, { dateISO: today(), startedAt: ago(1) }), 'open');
  g.db.training.logs = [g.log(2)];
  let ui = g.home();
  try {
    assert.ok(ui.has('You left this at 2 of ' + g.all + ' sets') && ui.has('Carry on with ' + short(g.session)));
    ui.click('Finish it there');
  } finally { ui.unmount(); }
  assert.ok(g.db.training.logs[0].endedAt, 'or you can close it');
  g.db.training.logs = [g.log(2)];
  ui = g.player();
  try {
    // Past half way while you are in it, the page does not turn into a correction.
    for (let i = 0; i < g.all - 3; i++) S.log(ui, 8);
    assert.ok(!ui.has('Editing') && ui.host.querySelector('.lb-stage'));
  } finally { ui.unmount(); }
  assert.equal(T.sessionState(g.db.training.logs[0], today(), Date.now()), 'open', 'nor count as over if the phone reloads');
});

test('what you finished today stays in front of you, and the next one is only named', () => {
  const g = setup(), next = T.weekSessions(g.block, 1).slice().sort((a, b) => a.dayOfWeek - b.dayOfWeek).find(s => s.id !== g.session.id);
  g.db.training.logs = [g.log(g.all, { dateISO: today(), startedAt: ago(1), endedAt: ago(0) })];
  const ui = g.home();
  try {
    assert.ok(ui.has('Next is ' + short(next)), ui.text.slice(0, 300));
    assert.ok(!ui.has('Start '), 'nobody is told to train again');
    ui.click('See ' + short(next));
    assert.ok(ui.has('Start ' + short(next)));
  } finally { ui.unmount(); }
});

test('a swapped lift does not come back through the sync, and a ticked set always does', () => {
  const row = (id, i, over) => Object.assign({ id, itemId: 'a', exerciseId: 'x', setIndex: i, type: 'work', weightKg: 60, reps: null, done: false }, over);
  const merge = (a, b) => Store.mergeStates({ _rev: 200, training: { logs: [a] } }, { _rev: 100, training: { logs: [b] } }).training.logs[0];
  const L = (sets, gone) => Object.assign({ id: 'L', dateISO: '2026-12-22', sets }, gone ? { gone } : null);
  const swapped = L([row('n1', 0, { done: true }), row('n2', 1)], { o1: ['2026-12-23T08:00:00Z', 0], o2: ['2026-12-23T08:00:00Z', 0] });
  assert.deepEqual(merge(swapped, L([row('o1', 0), row('o2', 1)])).sets.map(s => s.id), ['n1', 'n2']);
  assert.deepEqual(merge(L([row('o1', 0), row('o2', 1)]), swapped).sets.map(s => s.id), ['n1', 'n2'], 'whichever copy is newer');
  assert.ok(merge(swapped, L([row('o1', 0, { done: true, reps: 8 })])).sets.some(s => s.id === 'o1'), 'work done on the other phone is work');
  assert.ok(merge(L([row('o1', 0)], { o1: ['2026-12-23T08:05:00Z', 2] }), L([], { o1: ['2026-12-23T08:00:00Z', 0] })).sets.some(s => s.id === 'o1'), 'and Undo wins over the removal before it');
});

test('the page writes down what it took out, and old leftovers go when it opens', () => {
  const g = setup(), it = g.items[0], n = it.target.sets;
  const l = g.log(1, { dateISO: today(), startedAt: ago(1) });
  l.sets = l.sets.concat(Array.from({ length: n }, (_, i) => ({ id: 'ghost' + i, exerciseId: 'bench', itemId: it.id, setIndex: i, type: 'work', weightKg: 60, reps: null, done: false })));
  g.db.training.logs = [l];
  const ui = g.player();
  try {
    assert.equal(line(ui), n, 'the plan\'s sets and no others');
    S.press(ui, 'One set more');
    assert.equal(line(ui), n + 1);
    assert.ok(g.db.training.logs[0].gone.ghost0, 'the leftovers are named as gone');
    const id = g.db.training.logs[0].sets.filter(s => s.itemId === it.id).pop().id;
    S.press(ui, 'One set fewer');
    assert.equal(g.db.training.logs[0].gone[id][1], 0);
    S.press(ui, 'Undo');
    assert.equal(line(ui), n + 1);
    assert.equal(g.db.training.logs[0].gone[id][1], 2, 'Undo takes the word back');
  } finally { ui.unmount(); }
});

test('the number of sets is said, ends the lift, and changes in one place', () => {
  const g = setup(), n = g.items[0].target.sets, ui = g.player();
  try {
    S.setWeight(ui, 40); S.ready(ui);
    assert.ok(ui.has('Set 1 of ' + n) && ui.has(n + ' sets, as planned'));
    S.press(ui, 'One set more');
    assert.ok(ui.has((n + 1) + ' sets, plan says ' + n));
    // Any one set can go: tap it, remove it.
    ui.clickEl(S.slots(ui)[n]); S.press(ui, 'Remove set');
    assert.ok(ui.has(n + ' sets, as planned'));
    for (let i = 0; i < n; i++) S.log(ui, 8);
    if (ui.has('Any more reps in you?')) S.press(ui, 'Skip');
    assert.notEqual(S.liftName(ui), nameOf(g.items[0]), 'the planned sets done, the page turns');
    S.goLift(ui, nameOf(g.items[0]));
    assert.match(S.gold(ui).textContent, /^(Next|Back to)/, 'and the way on is the next lift');
    assert.ok(!ui.has('one more set'), 'never another set');
    ui.clickEl(S.slots(ui)[0]); S.press(ui, 'Remove set');
    assert.equal(line(ui), n - 1, 'a set already written can go too');
  } finally { ui.unmount(); }
});

test('a new best takes the stage, says what it beat, and the clock keeps running', () => {
  const g = setup({ rest: true }), ex = g.items[0].exerciseId;
  g.db.training.logs = [{ id: 'old', dateISO: shift(today(), -7), endedAt: ago(168), sets: [{ id: 'o', exerciseId: ex, setIndex: 0, type: 'work', weightKg: 40, reps: 8, done: true }] }];
  const ui = g.player();
  try {
    S.setWeight(ui, 45);
    S.log(ui, 8);
    const stage = ui.host.querySelector('.lb-stage.best');
    assert.ok(stage && /NEW BEST/.test(stage.textContent) && /45 × 8/.test(stage.textContent) && /It was 40/.test(stage.textContent), S.says(ui));
    assert.ok(ui.host.querySelector('.lb-top .lb-clock'), 'the rest is still counting, at the top');
    S.press(ui, 'Undo');
    assert.ok(!ui.host.querySelector('.lb-stage.best'), 'taken back, it was not a best');
  } finally { ui.unmount(); }
});

test('the dinosaur says where you stand against your best, or one thing to think about', () => {
  const g = setup(), ex = g.items[0].exerciseId;
  g.db.training.logs = [{ id: 'old', dateISO: shift(today(), -7), endedAt: ago(168), sets: [{ id: 'o', exerciseId: ex, setIndex: 0, type: 'work', weightKg: 50, reps: 6, done: true }] }];
  const ui = g.player();
  const tip = () => { const el = ui.host.querySelector('.lb-say small'); return el ? el.textContent.replace(/\u00a0/g, ' ') : ''; };
  try {
    S.setWeight(ui, 45);
    assert.equal(tip(), '5kg under your best, 50 × 6.');
    S.log(ui, 6);
    assert.ok(tip().length > 8, 'and something else on the next set: ' + S.says(ui));
    assert.ok(!/under your best/.test(tip()));
  } finally { ui.unmount(); }
});

test('the logbook reads at arm\'s length: every ink on every ground it sits on, in both themes', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app/src/styles.css'), 'utf8');
  const of = (re, name) => { const all = [...css.matchAll(re)].map(m => m[1]).join(';'); const v = [...all.matchAll(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})', 'g'))].pop(); assert.ok(v, name); return v[1]; };
  const lum = h => { const f = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const light = /(?:^|\n)(?::root, \.theme-light|\.lb, \.lb-home[^{]*|\.theme-light \.tl\.lb) \{([^}]*)\}/g, dark = /(?:^|\n)(?:\.theme-dark|\.theme-dark \.lb, [^{]*) \{([^}]*)\}/g;
  [['light', light], ['dark', dark]].forEach(([name, re]) => {
    const c = k => of(re, k), paper = name === 'light' ? '#fffdf7' : c('lb-paper');
    [['muted', paper], ['muted', c('bg')], ['muted', c('lb-now')], ['lb-pencil', c('lb-now')], ['lb-pencil', paper], ['text', c('lb-now')]].forEach(([ink, on]) =>
      assert.ok(ratio(c(ink), on) >= 6.5, name + ' ' + ink + ' on ' + on + ' is ' + ratio(c(ink), on).toFixed(1)));
    assert.ok(ratio(c('lb-sign'), c('lb-step')) >= 6.5, name + ' steppers');
    assert.ok(ratio(c('lb-step'), c('lb-now')) >= 3, name + ' steppers stand off the row');
  });
});

test('a lift you add to a planned day asks how many sets, and a set can come off there', () => {
  const g = setup(), before = g.items.length;
  const ui = mount(A.SessionPreview, { db: g.db, update(fn) { fn(g.db); }, showToast() {}, session: g.session, block: g.db.training.blocks[0], onBack() {}, onStart() {} });
  const added = () => T.sessionItems(g.db.training.blocks[0].sessions.find(s => s.id === g.session.id))[before];
  const button = (rx) => Array.from(ui.doc.querySelectorAll('button')).find(b => rx.test(b.getAttribute('aria-label') || b.textContent));
  try {
    ui.clickEl(button(/^\+ Add a movement/));
    ui.type(ui.doc.querySelector('input[aria-label^="Search exercises"]'), 'barbell hip thrust');
    ui.clickEl(button(/^Barbell hip thrust/));
    const n = added().target.sets;
    assert.ok(n > 1 && ui.has('Sets and reps'), 'the sheet is open on it');
    ui.clickEl(button(/^Fewer sets$/));
    assert.equal(added().target.sets, n - 1);
  } finally { ui.unmount(); }
});

test('a lift added mid-workout loses a set, and it stays lost when you come back', () => {
  const g = setup();
  let ui = g.player();
  try {
    S.all(ui); S.press(ui, 'Add a lift');
    ui.type(ui.doc.querySelector('input[aria-label^="Search exercises"]'), 'barbell hip thrust');
    S.press(ui, 'Barbell hip thrust');
    const n = line(ui);
    S.press(ui, 'One set fewer');
    assert.equal(line(ui), n - 1);
    ui.unmount(); ui = g.player();
    S.goLift(ui, 'Barbell hip thrust');
    assert.equal(line(ui), n - 1);
  } finally { ui.unmount(); }
});
