'use strict';
/* Design 51, the logbook: a whole workout, as it goes at the gym.
 * Written from walking a full session set by set (design-plans/51-train-logbook/02-sweep.md): machines
 * are taken, a set comes up short, a thumb bounces, the phone dies half way. Each test is one of those. */
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');
const S = require('./helpers/session.js');

const A = app();
const T = A.Training;
const today = () => A.Store.todayISO();
const shift = (iso, d) => new Date(Date.parse(iso + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
const nameOf = (it) => (T.byId(it.exerciseId) || {}).name;

/* A session with two weeks behind it: last week 60 for `reps`, the week before 57.5. */
function gym(over) {
  const o = Object.assign({ reps: 7, rest: false }, over);
  const block = T.generateBlock(o.style || { style: 'minmax', shape: 'minmax6', weeks: 6, daysPerWeek: 5, sessionMinutes: 60 });
  const db = accountWith(block);
  block.startISO = shift(today(), -7);
  db.training.prefs.restTimer = !!o.rest;
  const session = T.weekSessions(block, 2)[0], prev = T.weekSessions(block, 1)[0];
  const items = T.sessionItems(session);
  const old = (id, days, sess, kg, notes) => ({ id, dateISO: shift(today(), -days), blockId: block.id, sessionId: sess, name: session.name, exerciseNotes: notes || {},
    startedAt: shift(today(), -days) + 'T09:00:00.000Z', endedAt: shift(today(), -days) + 'T10:00:00.000Z',
    sets: items.reduce((a, e) => a.concat(Array.from({ length: e.target.sets || 2 }, (_, si) => ({ exerciseId: e.exerciseId, itemId: sess ? (prev.exercises.find(x => x.exerciseId === e.exerciseId) || e).id : null, setIndex: si, type: 'work', weightKg: kg, reps: o.reps, done: true }))), []) });
  if (!o.fresh) db.training.logs = [old('w0', 14, null, 57.5), old('w1', 7, prev.id, 60, { [items[0].exerciseId]: 'Elbows in' })];
  const toasts = [];
  let out = null;
  const open = (extra) => mount(A.SessionPlayer, Object.assign({ db, update(fn) { fn(db); }, showToast(m) { toasts.push(m); }, sessionId: session.id, blockId: block.id, onExit() {}, onFinish() { out = 'done'; } }, extra));
  return { block, db, session, items, open, toasts, out: () => out, log: () => db.training.logs.find(l => l.dateISO === today()) };
}
const run = (g, fn, extra) => { const ui = g.open(extra); try { fn(ui); } finally { ui.unmount(); } };
const did = (g, i) => (g.log() ? g.log().sets.filter(s => s.exerciseId === g.items[i].exerciseId && s.done && s.type !== 'warmup') : []);
const finishLift = (ui, n) => { const at = S.liftName(ui); for (let i = 0; i < 6 && S.liftName(ui) === at && !ui.has('Any more reps in you?'); i++) S.log(ui, n); };

test('last week is in pencil beside today, and tapping its date turns back another week', () => {
  run(gym(), (ui) => {
    S.ready(ui);
    assert.match(S.slots(ui)[0].textContent, /60 × 7/);
    assert.ok(ui.has('Last week'));
    ui.click('Last week');
    assert.ok(ui.has('2 weeks ago') && /57\.5 × 7/.test(S.slots(ui)[0].textContent), S.slots(ui)[0].textContent);
    S.log(ui, 7);
    assert.ok(ui.has('Last week'), 'writing a set brings it back to the week you are beating');
  });
});

test('a bounced thumb writes one set', () => {
  const g = gym();
  run(g, (ui) => {
    S.ready(ui); S.go(ui); ui.clickEl(S.gold(ui));
    assert.equal(did(g, 0).length, 1);
  });
});

test('Undo takes back one thing at a time, as far as the page goes', () => {
  const g = gym();
  run(g, (ui) => {
    S.log(ui, 7); S.log(ui, 6);
    assert.equal(did(g, 0).length, 2);
    S.press(ui, 'Undo'); assert.equal(did(g, 0).length, 1);
    S.press(ui, 'Undo'); assert.equal(did(g, 0).length, 0);
    assert.equal(S.liftName(ui), nameOf(g.items[0]), 'and you are back where it happened');
  });
});

test('hop to any lift and back: what you wrote is still there', () => {
  const g = gym();
  run(g, (ui) => {
    S.log(ui, 7);
    S.goLift(ui, nameOf(g.items[3]));
    S.log(ui, 7);
    S.goLift(ui, nameOf(g.items[0]));
    assert.match(S.aria(S.slots(ui)[0]), /^Set 1, 60.* for 7 reps/);
    assert.equal(did(g, 3).length, 1);
  });
});

test('a machine that is taken goes to the end and comes round again', () => {
  const g = gym();
  run(g, (ui) => {
    S.ready(ui); S.cant(ui).click('Come back to it');
    assert.equal(S.liftName(ui), nameOf(g.items[1]));
    assert.equal(S.aria(S.lifts(ui).pop()).split(',')[0], nameOf(g.items[0]));
    S.press(ui, 'Undo');
    assert.equal(S.liftName(ui), nameOf(g.items[0]), 'or undo it');
  });
});

test('swapping half way keeps the sets already done under the lift they were done on', () => {
  const g = gym();
  run(g, (ui) => {
    S.log(ui, 7);
    S.cant(ui);
    const alt = ui.host.querySelector('.lb-alt');
    const name = alt.querySelector('span').textContent;
    ui.clickEl(alt);
    if (ui.has('Just today')) ui.click('Just today');
    assert.equal(did(g, 0).length, 1, 'the first set is still that machine\'s');
    assert.ok(S.lifts(ui).some(b => S.aria(b).indexOf(name + ',') === 0), 'and the rest are on the new one: ' + S.lifts(ui).map(S.aria).join('|'));
  });
});

test('a set short of the range is written plainly, never as a beat, and the next one comes down', () => {
  const g = gym({ reps: 6 });
  run(g, (ui) => {
    S.setWeight(ui, 70); S.log(ui, 3);
    assert.doesNotMatch(S.aria(S.slots(ui)[0]), /beat last time/, 'more weight for three reps is not progress');
    assert.ok(+S.weight(ui) < 70, 'the next set is lighter: ' + S.weight(ui));
  });
});

test('any weight a machine can show is kept as typed', () => {
  const g = gym();
  run(g, (ui) => {
    S.setWeight(ui, '61.25'); assert.equal(S.weight(ui), '61.25');
    S.log(ui, 7); assert.equal(did(g, 0)[0].weightKg, 61.25);
  });
});

test('a set written wrong is put right in place', () => {
  const g = gym();
  run(g, (ui) => {
    S.log(ui, 7);
    ui.clickEl(S.slots(ui)[0]);
    S.press(ui, 'One rep fewer');
    assert.match(S.gold(ui).textContent, /^Change to 60 × 6/);
    S.go(ui);
    assert.deepEqual(did(g, 0).map(s => s.reps), [6]);
  });
});

test('a note stays with the lift, shows as last week\'s next time, and a seat height can become the set-up', () => {
  const g = gym(), box = '.lb-note input';
  run(g, (ui) => {
    S.ready(ui);
    assert.equal(ui.host.querySelector(box).getAttribute('placeholder'), 'Last week: Elbows in');
    S.keep(ui, box, 'Seat 4 felt better');
    S.log(ui, 7);
    assert.equal(g.log().exerciseNotes[g.items[0].exerciseId], 'Seat 4 felt better');
    assert.ok(ui.has('Is that how you set the machine up?'));
    ui.click('Save as set-up');
    assert.equal(g.db.training.prefs.machineSetup[g.items[0].exerciseId], 'Seat 4 felt better');
    S.press(ui, 'One rep more');                                  // the page draws again
    assert.match(ui.host.querySelector('.lb-sub').textContent, /Seat 4 felt better/);
    assert.ok(!ui.has('Is that how you set the machine up?'), 'asked once');
  });
});

test('how hard it was is asked once, when the lift ends, and not again if you leave and come back', () => {
  const g = gym({ style: { style: 'landmarks', weeks: 4, daysPerWeek: 4, sessionMinutes: 60 } });
  run(g, (ui) => {
    finishLift(ui, 7);
    assert.ok(ui.has('Any more reps in you?'), ui.text.slice(0, 300));
  });
  run(g, (ui) => { S.goLift(ui, nameOf(g.items[0])); assert.ok(!ui.has('Any more reps in you?'), 'reopened: not asked again'); });
});

test('answering on the last set alone still moves next time\'s weight', () => {
  const sets = (rir) => [0, 1, 2].map(i => ({ setIndex: i, type: 'work', weightKg: 60, reps: 10, done: true, rir: i === 2 ? rir : null }));
  const say = (rir) => T.progressExercise({ sets: 3, repLow: 8, repHigh: 12, rir: 2 }, sets(rir), T.byId('machine_chest'), {});
  assert.notDeepEqual([say(0).action, say(0).loadKg, say(0).reason], [say(4).action, say(4).loadKg, say(4).reason], 'the answer has to count for something');
});

test('rest is remembered for the lift, not the whole app', () => {
  const g = gym({ rest: true });
  run(g, (ui) => {
    S.about(ui); S.press(ui, '15 seconds more rest'); S.press(ui, 'Close');
    const m = g.db.training.prefs.liftRest;
    assert.deepEqual(Object.keys(m), [g.items[0].exerciseId]);
    S.log(ui, 7);
    assert.equal(g.db.training.restRun.seconds, m[g.items[0].exerciseId]);
  });
});

test('warm-ups are steps, logged as nothing, and offered once', () => {
  const g = gym();
  run(g, (ui) => {
    assert.match(S.gold(ui).textContent, /Warm-up done/);
    for (let i = 0; i < 5 && /Warm-up/.test(S.gold(ui).textContent); i++) S.go(ui);
    assert.match(S.gold(ui).textContent, /^Write in 60 × /);
    assert.equal(did(g, 0).length, 0);
    S.log(ui, 7);
    assert.equal(g.log().sets.filter(s => s.done).length, 1, 'only the working set is in the book');
  });
});

test('the whole session, start to finish: the page says how many sets beat last time', () => {
  const g = gym();
  run(g, (ui) => {
    for (let i = 0; i < 80 && S.inSession(ui) && !/^Finish/.test((S.gold(ui) || {}).textContent || ''); i++) {
      if (ui.has('Any more reps in you?')) { S.press(ui, '1 or 2'); continue; }
      S.log(ui, 8);
    }
    S.go(ui);
    const sets = g.log().sets.filter(s => s.done).length;
    assert.ok(g.log().endedAt, 'closed');
    const n = +/(\d+)\s*of (\d+) sets beat last time/.exec(ui.text.replace(/\s+/g, ' '))[1];
    assert.ok(n > 0 && n <= sets, n + ' of ' + sets);
    g.items.forEach(it => assert.ok(ui.has(nameOf(it)), nameOf(it) + ' is on the page'));
    assert.ok(ui.has('Next time'), 'and what it does to next week');
    ui.click('Not finished? Go back');
    assert.ok(S.inSession(ui) && !g.log().endedAt, 'a finish tapped by mistake reopens it');
  });
});

test('a session opened and left the same day does not hide what was lifted that day', () => {
  const g = gym(), last = g.db.training.logs[1];
  g.db.training.logs.splice(1, 0, Object.assign({}, last, { id: 'left', sets: last.sets.map(s => Object.assign({}, s, { weightKg: 0, reps: null, done: false })) }));
  run(g, (ui) => { S.ready(ui); assert.equal(S.weight(ui), '60', 'the weight is on the line, not asked for'); });
});

test('a weight that is on the rack beats one worked out from a step', () => {
  const sets = (kg, reps) => [0, 1].map(i => ({ exerciseId: 'db_ohp', setIndex: i, type: 'work', weightKg: kg, reps, done: true }));
  const logs = [{ id: 'a', dateISO: '2026-12-01', sets: sets(22.5, 8) }, { id: 'b', dateISO: '2026-12-08', sets: sets(25, 4) }];
  const p = T.prefillSets({ exerciseId: 'db_ohp', target: { sets: 2, repLow: 6, repHigh: 8, rir: 1 } }, logs, [], { style: 'minmax' });
  assert.equal(p.sets[0].weightKg, 22.5, 'not 22, which this gym does not have');
});

test('the reps waiting on the line follow how today is going against last time', () => {
  const t = { repLow: 6, repHigh: 8 }, set = (r, was) => ({ weightKg: 40, reps: r, lastTime: was ? { weightKg: 40, reps: was } : null });
  assert.equal(A.lbLikely(null, { weightKg: 40, reps: 7 }, 40, t), 7);
  assert.equal(A.lbLikely(set(7, 7), { weightKg: 40, reps: 7 }, 40, t), 7, 'level so far, so level again');
  assert.equal(A.lbLikely(set(8, 7), { weightKg: 40, reps: 6 }, 40, t), 7, 'one up so far, so one up again');
  assert.equal(A.lbLikely(set(8, null), null, 40, t), 7, 'nothing to go on but the set before');
});

// ---- the Train page -----------------------------------------------------------------------------

test('the Train page flips back to last week and starts at the lift you tap', () => {
  const g = gym(), calls = [], went = [];
  const ui = mount(A.TrainHome, { db: g.db, update(fn) { fn(g.db); }, showToast() {}, isPremium: true, onUpgrade() {}, block: g.block, onOpen() {}, onFreeform() {},
    onResume(s, b, o) { calls.push([s.id, o]); }, go(n, p) { went.push([n, p]); } });
  try {
    const rows = () => Array.from(ui.host.querySelectorAll('.lb-page .lb-row'));
    assert.equal(rows().length, g.items.length);
    assert.match(rows()[0].textContent, /60kg/, 'with last time\'s weight');
    ui.clickEl(rows()[2]);
    assert.deepEqual(calls.pop(), [g.session.id, { lift: g.items[2].id }]);
    ui.click('Short on time?');
    assert.deepEqual(calls.pop()[1], { short: true });
    ui.click('Last week');
    assert.match(rows()[0].textContent, /60kg ×.*7/, 'what was written, not what is planned');
    ui.click('Open this page');
    assert.equal(went.pop()[1].logId, 'w1');
    ui.click('Back to next');
    assert.ok(ui.has('Start '));
  } finally { ui.unmount(); }
  run(g, (p) => assert.equal(S.liftName(p), nameOf(g.items[2]), 'and the session opens there'), { lift: g.items[2].id });
});
