'use strict';
// "2-3 sets" lines, your own rest time, and PPL Hybrid's leg-day abs.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');
const S = require('./helpers/session.js');

const A = app();
const T = A.Training;
require('./fixtures/hybrid-programme.js').useHybrid(T);

test('a line with an optional set lays out its sets and then the optional one', () => {
  const pre = T.prefillSets({ exerciseId: 'db_curl', target: { sets: 2, setsOptional: 1, repLow: 8, repHigh: 12, rir: 0, rirLast: 0 } }, [], []);
  assert.equal(pre.sets.length, 3);
  assert.deepEqual(pre.sets.map(s => !!s.optional), [false, false, true]);
  assert.equal(T.setsLabel({ sets: 2, setsOptional: 1 }), '2-3');
  assert.equal(T.setsLabel({ sets: 3 }), '3');
});

test('PPL Hybrid: "2-3 sets" lines are two plus an optional third, rest is three minutes, abs on both leg days', () => {
  const p = T.programmeOf('pplh5');
  const upper = p.template.find(d => d.name === 'Upper').exercises;
  for (const id of ['machine_overhead_extension', 'db_curl']) {
    const e = upper.find(x => x.exerciseId === id);
    assert.deepEqual([e.target.sets, e.target.setsOptional], [2, 1], id);
  }
  for (const d of p.template) for (const e of d.exercises) assert.equal(e.target.restSec, 180, d.name + ' ' + e.exerciseId);
  for (const name of ['Lower 1', 'Legs 2']) {
    const ids = p.template.find(d => d.name === name).exercises.map(e => e.exerciseId);
    assert.equal(ids[0], 'hanging_knee_raise', name + ' opens with hanging knee raises');
    assert.equal(ids[ids.length - 1], 'machine_crunch2', name + ' finishes with the machine crunch');
  }
  // It survives being turned into a block.
  const b = T.programmeBlock('pplh5');
  const line = T.weekSessions(b, 1)[0].exercises.find(e => e.exerciseId === 'db_curl');
  assert.equal(line.target.setsOptional, 1);
});

function upperDay(prefs) {
  const block = T.programmeBlock('pplh5', { startISO: A.Store.todayISO() });
  const db = accountWith(block);
  Object.assign(db.training.prefs, { restTimer: true }, prefs || {});
  const session = T.weekSessions(block, 1).find(s => s.name === 'Upper');
  let live = db;
  const ui = mount(A.SessionPlayer, {
    db: live, showToast() {}, onExit() {}, onFinish() {}, onFocusMode() {},
    sessionId: session.id, blockId: block.id, update(fn) { fn(live); },
  });
  return { ui, live: () => live };
}

test('the optional set is shown, and a movement is finished without it', () => {
  const { ui } = upperDay();
  try {
    S.all(ui);
    assert.ok(ui.has('2-3 ×') || ui.has('2–3 ×'), 'a 2-3 line reads as one in the list: ' + ui.text.slice(-700));
    S.press(ui, 'Close');
    S.goLift(ui, 'Overhead Machine Triceps Extension');
    if (S.btns(ui).some(b => S.aria(b) === 'No particular one')) S.press(ui, 'No particular one');
    assert.ok(S.slots(ui).some(b => /Optional/.test(b.textContent)), 'the optional set says what it is');
    assert.ok(S.lifts(ui).some(b => S.aria(b).indexOf('Overhead Machine Triceps') === 0 && /0 of 2 sets/.test(S.aria(b))), 'and is not counted as one of the sets to do');
    S.log(ui, 10); S.log(ui, 10);
    assert.ok(/Optional/.test(S.says(ui) + S.slots(ui)[2].textContent) && ui.has('Skip it'), 'offered once the two are in: ' + ui.text.slice(0, 400));
    assert.ok(S.lifts(ui).some(b => /2 of 2 sets done/.test(S.aria(b))), 'and the movement already counts as done');
    ui.click('Skip it');
    assert.ok(!/overhead machine triceps/i.test(S.liftName(ui)), 'one tap moves on without it');
  } finally { ui.unmount(); }
});

test('your rest time replaces the plan\'s on every set', () => {
  const rest = (prefs) => {
    const u = upperDay(prefs);
    try {
      S.goLift(u.ui, S.lifts(u.ui).map(b => S.aria(b).split(',')[0]).find(n => /overhead machine triceps/i.test(n)));
      S.log(u.ui, 10);
      return u.live().training.restRun.seconds;
    } finally { u.ui.unmount(); }
  };
  assert.equal(rest(), 180, 'the plan\'s three minutes by default');
  assert.equal(rest({ restSec: 150 }), 150, 'and yours when set');
});
