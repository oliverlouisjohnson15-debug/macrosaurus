'use strict';
/* Logging a set in the session player: the per-set "last time" line, the steppers, the back-off set
 * that follows the weight you actually lifted, and the coaching note giving way once you start. */
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');
const S = require('./helpers/session.js');

const A = app();
const T = A.Training;
const minmax = () => T.generateBlock({ style: 'minmax', shape: 'minmax6', weeks: 6, daysPerWeek: 5, sessionMinutes: 60 });
const kg = (w) => w + 'kg';

test('vsLastTime: same weight compares reps, heavier says by how much, lighter uses e1RM', () => {
  const at = (w, r, lw, lr) => A.vsLastTime({ done: true, weightKg: w, reps: r, lastTime: { weightKg: lw, reps: lr } }, kg);
  assert.deepEqual(at(45, 9, 45, 6), { tone: 'ahead', text: '+3 reps on last time' });
  assert.deepEqual(at(45, 6, 45, 6), { tone: 'level', text: 'Matched last time' });
  assert.equal(at(45, 5, 45, 6).tone, 'behind');
  assert.deepEqual(at(47.5, 6, 45, 6), { tone: 'ahead', text: '+2.5kg on last time' });
  assert.equal(at(40, 12, 45, 6).tone, 'ahead', 'twelve at 40 beats six at 45');
  assert.equal(at(40, 9, 45, 6).tone, 'behind', 'nine at 40 does not');
  assert.equal(at(40, 6, 45, 6).tone, 'behind');
  assert.equal(A.vsLastTime({ done: false, weightKg: 45, reps: 9, lastTime: { weightKg: 45, reps: 6 } }, kg), null);
});

test('a set beats last time only when it is a better set, and that is what the finish page counts', () => {
  const st = (w, r, lw, lr, lo) => A.setState({ done: true, weightKg: w, reps: r, lastTime: { weightKg: lw, reps: lr } }, lo);
  assert.equal(st(45, 9, 45, 6, 6), 'up');
  assert.equal(st(45, 5, 45, 7, 6), 'done');
  assert.equal(st(50, 4, 45, 6, 6), 'done', 'heavier, but short of the range, is not a beat');
  assert.equal(A.setState({ done: false }, 6), 'todo');
});

// Week 2's first session has a both-to-failure isolation line, which is where back-off sets live.
function withHistory() {
  const block = minmax();
  const session = T.weekSessions(block, 2)[0];
  const items = T.sessionItems(session);
  const sets = [];
  items.forEach(it => [[40, 7], [34, 7]].forEach(([w, r], i) => sets.push({ exerciseId: it.exerciseId, weightKg: w, reps: r, done: true, type: 'work', setIndex: i })));
  const d = accountWith(block);
  d.training.logs = [{ id: 'old', dateISO: '2020-01-01', sets }];
  return { block, session, items, d };
}
const props = ({ block, session, d }) => ({ db: d, update(fn) { fn(d); }, showToast() {}, sessionId: session.id, blockId: block.id, onExit() {} });

test('each set says what it did last time, and nothing says it twice', () => {
  const ctx = withHistory();
  const ui = mount(A.SessionPlayer, props(ctx));
  try {
    S.ready(ui);
    assert.deepEqual(S.slots(ui).map(b => b.textContent), ['140 × 740×7', '234 × 7']);
    assert.ok(!ui.has('Last time:'), 'no separate summary line');
  } finally { ui.unmount(); }
});

test('the steppers nudge the set you are on, and the reps wait on what it did last time', () => {
  const ctx = withHistory();
  const ui = mount(A.SessionPlayer, props(ctx));
  try {
    S.ready(ui);
    assert.equal(S.reps(ui), 7, 'same weight, so last time\'s reps are on the line');
    assert.match(S.says(ui), /7 last time\. Get 8/, 'and one more is what to go for');
    S.press(ui, 'One rep more');
    assert.equal(S.reps(ui), 8);
    const before = +S.weight(ui);
    S.openWeight(ui); S.press(ui, 'Up to '); S.press(ui, 'Close');
    assert.ok(+S.weight(ui) > before, before + ' -> ' + S.weight(ui));
    assert.ok(S.reps(ui) < 8, 'heavier asks for fewer: ' + S.reps(ui));
  } finally { ui.unmount(); }
});

test('a back-off set follows the top-set weight you actually lifted', () => {
  const ctx = withHistory();
  const ii = ctx.items.findIndex(it => it.target && it.target.rir === 0);
  assert.ok(ii > 0, 'fixture has a both-to-failure line');
  const id = ctx.items[ii].exerciseId;
  const ui = mount(A.SessionPlayer, props(ctx));
  try {
    S.goLift(ui, T.byId(id).name);
    S.setWeight(ui, 50); S.log(ui, 8);
    const spec = T.loadSpecFor(id, {});
    assert.equal(+S.weight(ui), T.toMachine(T.backOffLoad(50, T.byId(id), spec), spec));
    assert.ok(/15% under your top set/.test(ui.text), 'and says what it is under: ' + ui.text.slice(0, 500));
  } finally { ui.unmount(); }
});

test('a fixed rep target reads "10 reps", not "10–10 reps"', () => {
  const ctx = withHistory();
  ctx.session.exercises.forEach(x => { if (x.target) { x.target.repLow = 10; x.target.repHigh = 10; } });
  const ui = mount(A.SessionPlayer, props(ctx));
  try {
    S.ready(ui);
    assert.ok(!ui.has('10 to 10'), 'no doubled range');
    assert.ok(/Aim for 10 reps/.test(ui.text));
  } finally { ui.unmount(); }
});
