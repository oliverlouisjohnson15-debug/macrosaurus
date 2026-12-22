'use strict';
/* Short on time, and filling the gaps in a programme already running (design 50). */
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');
const S = require('./helpers/session.js');
const A = app();
const T = A.Training;

const today = () => A.Store.todayISO();
const linesOf = (s) => T.sessionItems(s).map((e, i) => ({ key: 'k' + i, exerciseId: e.exerciseId, sets: e.target.sets, rest: e.target.restSec, superset: null }));

test('fitting a session to the time you have pairs first, and never drops a big lift', () => {
  T.PROGRAMMES.forEach(p => T.weekSessions(T.programmeBlock(p.key), 1).forEach(s => {
    const lines = linesOf(s), at = lines.map(l => l.sets).join();
    for (const mins of [60, 45, 30]) {
      const f = T.fitSession(lines, mins);
      assert.ok(f.after <= f.before, 'never longer');
      assert.strictEqual(f.fits, f.after <= mins, 'and it says when it could not');
      f.ops.filter(o => o.type === 'drop').forEach(o => {
        const pat = T.byId(lines.find(l => l.key === o.key).exerciseId).pattern;
        assert.ok(pat === 'isolation' || pat === 'core', p.key + ' ' + s.name + ' dropped a ' + pat);
      });
      f.ops.filter(o => o.type === 'sets').forEach(o => assert.ok(o.to >= 2 && o.to < o.from));
      if (f.ops.length) assert.strictEqual(f.ops.some(o => o.type !== 'pair') && T.fitSession(lines, f.before).ops.length, f.ops.some(o => o.type !== 'pair') ? 0 : false);
    }
    assert.strictEqual(lines.map(l => l.sets).join(), at, 'the plan itself is not edited');
  }));
});

function qp(over) {
  const block = T.programmeBlock('qp5', { startISO: today() });
  const d = accountWith(block, over);
  return { block, d };
}

test('Short on time shows what goes, cuts today only, and Undo brings it back', () => {
  const { block, d } = qp();
  const s = T.weekSessions(block, 1)[0];
  const plan = JSON.stringify(s.exercises);
  let undo = null;
  const ui = mount(A.SessionPlayer, { db: d, update(fn) { fn(d); }, showToast(m, l, f) { if (f) undo = f; }, sessionId: s.id, blockId: block.id, onExit() {} });
  try {
    const before = S.lifts(ui).map(S.aria).join('|');
    S.menu(ui).click('Short on time');
    assert.ok(ui.has('30'), ui.text.slice(-500));
    ui.click('30');
    const go = S.btns(ui).filter(b => /ms-a/.test(b.className)).pop();
    ui.clickEl(go);
    assert.notStrictEqual(S.lifts(ui).map(S.aria).join('|'), before, 'the session is shorter');
    assert.strictEqual(JSON.stringify(T.weekSessions(d.training.blocks[0], 1)[0].exercises), plan, 'and the programme is not');
    assert.ok(undo, 'with a way back');
    require('react').act(() => undo());
    assert.strictEqual(S.lifts(ui).map(S.aria).join('|'), before);
  } finally { ui.unmount(); }
});

test('filling the gaps of a running programme adds to what is to come and leaves what is done', () => {
  const { block } = qp();
  const pulls = block.sessions.filter(s => s.name === 'Pull').sort((a, b) => a.week - b.week);
  const has = (s) => s.exercises.some(e => e.addedBy === 'macrosaurus');
  assert.ok(!block.sessions.some(has), 'as he wrote it until you ask');
  const n = T.addToRunning(block, { fromWeek: 1, logs: [{ sessionId: pulls[0].id }] });
  assert.ok(n > 0);
  assert.ok(!has(pulls[0]), 'a session with sets in it is left alone');
  assert.ok(pulls.slice(1).every(has));
  pulls.slice(1).forEach(s => assert.deepStrictEqual(s.exercises.map(e => e.order), s.exercises.map((e, i) => i)));
  assert.strictEqual(T.addToRunning(block, { fromWeek: 1, logs: [] }), 0, 'once');
});

test('the home page offers the gaps once, and Not now is an answer', () => {
  const { block, d } = qp();
  const mk = () => mount(A.TrainHome, { db: d, update(fn) { fn(d); }, showToast() {}, isPremium: true, onUpgrade() {}, block, onOpen() {}, onResume() {}, onFreeform() {}, go() {} });
  let ui = mk();
  try { assert.ok(ui.has('Add both'), ui.text.slice(0, 900)); ui.click('Not now'); } finally { ui.unmount(); }
  ui = mk();
  try { assert.ok(!ui.has('Add both')); } finally { ui.unmount(); }
});
