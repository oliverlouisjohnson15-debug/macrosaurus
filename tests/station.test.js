'use strict';
// Your station: the exact machine a programme line is done on at your gym, asked for in the
// session the first time the line comes up, kept on the gym by line and by movement.
// See design-plans/41-your-machine-for-this-line.md.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');

const A = app();
const T = A.Training;

const HS = { id: 'cu_hs_lp', name: 'Hammer Strength leg press', brand: 'Hammer Strength', variantOf: 'leg_press_wide', equipment: 'machine', primary: ['qu', 'gl'], pattern: 'squat', profile: 'mid', custom: true };
const lines = (b) => T.weekSessions(b, 1).flatMap(s => s.exercises);
const lineOf = (b, name) => lines(b).find(l => l.sourceName === name);

// ---- the engine --------------------------------------------------------------------------------

test('a line is keyed by its programme family and the author\'s name, so every version shares it', () => {
  const arms = T.programmeBlock('an4_arms'), quad = T.programmeBlock('an4_quad');
  assert.equal(T.lineKey(arms, lineOf(arms, 'Hip Dominant Leg Press')), 'an4|Hip Dominant Leg Press');
  assert.equal(T.lineKey(quad, lineOf(quad, 'Hip Dominant Leg Press')), 'an4|Hip Dominant Leg Press');
  assert.equal(T.lineKey(arms, { exerciseId: 'leg_press' }), null, 'a line with no author name has no key');
});

test('only kit that differs gym to gym asks, and an answer stops it asking', () => {
  const b = T.programmeBlock('an4_glute');
  const asks = lines(b).filter(l => T.stationAsks(b, l, null, [], {})).map(l => l.sourceName);
  assert.ok(asks.includes('Hip Dominant Leg Press') && asks.includes('Seated Leg Curl'));
  assert.ok(!asks.includes('Romanian Deadlift (Barbell)'), 'a barbell is a barbell');
  assert.ok(!asks.includes('Bench Press (Dumbbell)'), 'and dumbbells are dumbbells');
  const tr = { gyms: [], prefs: {} };
  T.rememberStation(tr, b, lineOf(b, 'Seated Leg Curl'), null);
  assert.ok(!T.stationAsks(b, lineOf(b, 'Seated Leg Curl'), tr.gyms[0], [], {}), '"no particular one" is an answer');
  const sk = { [T.stationSkipKey(tr.gyms[0], b, lineOf(b, 'Seated Calf Raise'))]: 2 };
  assert.ok(!T.stationAsks(b, lineOf(b, 'Seated Calf Raise'), tr.gyms[0], [], sk), 'passed over twice, it stops asking');
});

test('the first answer with no gym saved makes one, and covers the movement in every plan', () => {
  const b = T.programmeBlock('an4_glute');
  const tr = { gyms: [], prefs: {} };
  const r = T.rememberStation(tr, b, lineOf(b, 'Hip Dominant Leg Press'), HS.id, { todayISO: '2026-12-04' });
  assert.ok(r.created && tr.gyms.length === 1 && tr.gyms[0].name === 'My gym' && tr.prefs.currentGymId === tr.gyms[0].id);
  assert.deepEqual(tr.gyms[0].lines['an4|Hip Dominant Leg Press'], { use: HS.id, at: '2026-12-04' });
  assert.equal(tr.gyms[0].machines.leg_press_wide.use, HS.id, 'any plan that asks for a wide-stance leg press here');
  assert.ok(r.everywhere);
});

test('two of his lines on one movement are two stations, and neither becomes the movement\'s', () => {
  const b = T.programmeBlock('an4_arms');
  const tr = { gyms: [], prefs: {} };
  const kneel = lineOf(b, 'Tricep Extension (Cable)'), stand = lineOf(b, 'Standing Overhead Tricep Extension (Cable)');
  assert.equal(kneel.exerciseId, stand.exerciseId, 'the library matched both to one movement');
  const r = T.rememberStation(tr, b, kneel, 'triceps_pressdown');
  assert.ok(r.shared && !r.everywhere);
  assert.equal(tr.gyms[0].machines.overhead_ext_cable, undefined);
  const g = tr.gyms[0];
  assert.equal(T.stationFor(b, kneel, g, []).id, 'triceps_pressdown');
  assert.equal(T.stationFor(b, stand, g, []).id, 'overhead_ext_cable', 'the other line is still asked');
});

test('a session is built on the line\'s machine first, the movement\'s second, the plan\'s last', () => {
  const b = T.programmeBlock('an4_glute');
  const gym = { id: 'g1', name: 'Iron Works', machines: { seated_leg_curl: { use: 'lying_leg_curl' } }, lines: { 'an4|Hip Dominant Leg Press': { use: HS.id } } };
  const out = T.applyGym(T.weekSessions(b, 1)[0].exercises, gym, [HS], b);
  const by = (n) => out.find(e => e.sourceName === n);
  assert.equal(by('Hip Dominant Leg Press').exerciseId, HS.id);
  assert.equal(by('Hip Dominant Leg Press').station, 'line');
  assert.equal(by('Seated Leg Curl').exerciseId, 'lying_leg_curl');
  assert.equal(by('Seated Leg Curl').station, 'gym');
  assert.equal(by('Romanian Deadlift (Barbell)').exerciseId, 'rdl');
  assert.equal(T.lineTitle(b, by('Hip Dominant Leg Press'), [HS]), 'Hip Dominant Leg Press', 'his line stays on top');
});

test('the gym lists its answers by programme', () => {
  const gym = { lines: { 'an4|Hip Dominant Leg Press': { use: HS.id }, 'an4|Seated Leg Curl': { asWritten: true } } };
  const g = T.gymStations(gym, [HS]);
  assert.equal(g.length, 1);
  assert.equal(g[0].title, 'Alberto Nuñez Upper/Lower');
  assert.deepEqual(g[0].rows.map(r => [r.line, r.name, r.asWritten]), [['Hip Dominant Leg Press', 'Hammer Strength leg press', false], ['Seated Leg Curl', null, true]]);
});

// ---- the workout -------------------------------------------------------------------------------

function glutesToday(withGym) {
  const block = T.programmeBlock('an4_glute', { startISO: A.Store.todayISO() });
  const db = accountWith(block);
  db.training.custom = [HS];
  if (withGym) db.training.gyms = [{ id: 'g1', name: 'Iron Works', type: 'commercial', equipment: [], machines: {}, lines: {} }];
  const session = T.weekSessions(block, 1)[0];
  return { block, db, session };
}
function open(db, block, session) {
  return mount(A.SessionPlayer, {
    db, update(fn) { fn(db); }, showToast() {}, gym: (db.training.gyms || [])[0] || null,
    sessionId: session.id, blockId: block.id, onExit() {},
  });
}

test('the first time a machine line comes up, the card asks which machine, and the pick sticks', () => {
  const { block, db, session } = glutesToday(true);
  let ui = open(db, block, session);
  try {
    ui.click('Hip Dominant Leg Press');
    assert.ok(ui.has('Which machine here?'), ui.text.slice(0, 600));
    ui.click('Pick my machine');
    assert.ok(ui.has('The plan says') && ui.has('Hammer Strength leg press'), 'your saved machine for this job is offered first');
    ui.clickEl(ui.findEl('Hammer Strength leg press'));
    assert.ok(ui.has('At Iron Works · Hammer Strength leg press'), 'named under his line: ' + ui.text.slice(0, 600));
    assert.ok(!ui.has('Which machine here?') || ui.text.indexOf('Which machine here?') > ui.text.indexOf('Hammer Strength leg press'));
  } finally { ui.unmount(); }
  assert.equal(db.training.gyms[0].lines['an4|Hip Dominant Leg Press'].use, HS.id);
  // Another session of the programme, another version even: it opens on the machine.
  const quad = T.programmeBlock('an4_quad', { startISO: A.Store.todayISO() });
  db.training.blocks = [quad];
  const hip = T.weekSessions(quad, 1).find(s => s.exercises.some(e => e.sourceName === 'Hip Dominant Leg Press'));
  ui = open(db, quad, hip);
  try {
    ui.click('Hip Dominant Leg Press');
    assert.ok(ui.has('At Iron Works · Hammer Strength leg press'), ui.text.slice(0, 500));
  } finally { ui.unmount(); }
});

test('"no particular one" is remembered, and with no gym saved the answer makes one', () => {
  const { block, db, session } = glutesToday(false);
  const ui = open(db, block, session);
  try {
    ui.click('Seated Leg Curl');
    ui.click('No particular one');
  } finally { ui.unmount(); }
  assert.equal(db.training.gyms.length, 1);
  assert.equal(db.training.gyms[0].name, 'My gym');
  assert.deepEqual(Object.keys(db.training.gyms[0].lines), ['an4|Seated Leg Curl']);
  assert.ok(db.training.gyms[0].lines['an4|Seated Leg Curl'].asWritten);
});

test('a new machine can be added from the sheet, with its maker one tap away', () => {
  const { block, db, session } = glutesToday(true);
  const ui = open(db, block, session);
  try {
    ui.click('Seated Leg Curl');
    ui.click('Pick my machine');
    ui.click('New machine');
    assert.ok(ui.findEl('Life Fitness') && ui.findEl('Panatta'), 'the makers, as chips');
  } finally { ui.unmount(); }
});

test('the preview says how many machines the workout will ask about', () => {
  const { block, db, session } = glutesToday(true);
  const ui = mount(A.SessionPreview, { db, update() {}, showToast() {}, session, block, onBack() {}, onStart() {} });
  try {
    assert.match(ui.text, /\d+ machines to pick at the gym: the workout asks which one you use, once/, ui.text.slice(0, 800));
  } finally { ui.unmount(); }
  // Answered, the preview names the machine under his line and stops counting it.
  db.training.gyms[0].lines['an4|Hip Dominant Leg Press'] = { use: HS.id };
  const again = mount(A.SessionPreview, { db, update() {}, showToast() {}, session, block, onBack() {}, onStart() {} });
  try {
    assert.ok(again.has('Hip Dominant Leg Press') && again.has('Hammer Strength leg press'), again.text.slice(0, 800));
  } finally { again.unmount(); }
});

test('the gym lists its machines by programme, and "Ask me again" forgets one', () => {
  const { db } = glutesToday(true);
  db.training.gyms[0].lines = { 'an4|Hip Dominant Leg Press': { use: HS.id }, 'an4|Seated Leg Curl': { asWritten: true } };
  db.training.prefs.currentGymId = 'g1';
  const ui = mount(A.GymPicker, { db, update(fn) { fn(db); }, onClose() {}, onPicked() {} });
  try {
    ui.clickEl(Array.from(ui.host.querySelectorAll('span')).find(x => x.textContent === 'Edit'));
    assert.ok(ui.has('Machines for Alberto Nuñez Upper/Lower'), ui.text.slice(0, 900));
    assert.ok(ui.has('Hammer Strength leg press') && ui.has('No particular machine'));
    ui.clickEl(ui.findEl('Hip Dominant Leg Press'));
    ui.click('Ask me again');
  } finally { ui.unmount(); }
  assert.deepEqual(Object.keys(db.training.gyms[0].lines), ['an4|Seated Leg Curl']);
});

test('his barbell bridge is its own movement, and his seated press is the dumbbell one the preview reads as', () => {
  const lines = (k) => T.programmeOf(k).template.flatMap(d => d.exercises);
  const bridge = lines('an4_glute').find(e => e.sourceName === 'Glute Bridge (Barbell)');
  const press = lines('an4_arms').find(e => e.sourceName === 'Seated Anterior Delt Press');
  assert.equal(T.byId(bridge.exerciseId).equipment, 'barbell');
  assert.equal(press.exerciseId, 'db_ohp');
  assert.ok(press.alts.includes('seated_bb_ohp'));
});

test('a block already running his seated press as a barbell moves to dumbbells, a hand swap does not', () => {
  const Store = require('../app/store.js');
  const line = (over) => Object.assign({ id: 'x', sourceName: 'Seated Anterior Delt Press', exerciseId: 'seated_bb_ohp', alts: ['bb_ohp', 'db_ohp', 'machine_ohp'], target: { sets: 3 } }, over);
  const s = Store.migrate({ training: { blocks: [
    { id: 'b1', sourceRef: { kind: 'programme', name: 'an4_arms' }, sessions: [{ id: 's1', exercises: [line({})] }] },
    { id: 'b2', sourceRef: { kind: 'programme', name: 'an4_arms' }, sessions: [{ id: 's2', exercises: [line({ baseExerciseId: 'db_ohp' })] }] },
  ] } });
  assert.equal(s.training.blocks[0].sessions[0].exercises[0].exerciseId, 'db_ohp');
  assert.equal(s.training.blocks[1].sessions[0].exercises[0].exerciseId, 'seated_bb_ohp');
});

test('a block started under his old short version name takes his own name, a name you typed does not', () => {
  const Store = require('../app/store.js');
  const s = Store.migrate({ training: { blocks: [
    { id: 'a', name: 'Alberto Nuñez Upper/Lower · Arms & delts', sourceRef: { kind: 'programme', name: 'an4_arms' }, sessions: [] },
    { id: 'b', name: 'My delts block', sourceRef: { kind: 'programme', name: 'an4_arms' }, sessions: [] },
  ] } });
  assert.equal(s.training.blocks[0].name, 'Alberto Nuñez Upper/Lower · Arms and Delts Dominant');
  assert.equal(s.training.blocks[1].name, 'My delts block');
  assert.equal(T.programmeBlock('an4_glute').name, 'Alberto Nuñez Upper/Lower · Glute-Ham Dominant');
});

test('"no particular one" in a session picked up again is kept, and stops asking', () => {
  const block = T.programmeBlock('an4_arms', { startISO: A.Store.todayISO() });
  const db = accountWith(block);
  db.training.gyms = [{ id: 'g1', name: 'Bodybuilding gym', type: 'commercial', equipment: [], machines: {}, lines: null }];
  db.training.prefs.currentGymId = 'g1';
  const session = T.weekSessions(block, 1)[0];
  const line = session.exercises.find(e => e.sourceName === 'Standing Lateral Raise (Cable)');
  // A set already in, the way a session reopened after the app reloads finds it.
  db.training.logs.push({ id: 'l1', sessionId: session.id, blockId: block.id, dateISO: A.Store.todayISO(),
    sets: [{ id: 's1', exerciseId: line.exerciseId, itemId: line.id, type: 'work', weightKg: 5, reps: 12, done: true }] });
  let ui = open(db, block, session);
  try {
    assert.ok(ui.has('Standing Lateral Raise (Cable)'), 'his name for the line, resumed: ' + ui.text.slice(0, 500));
    assert.ok(ui.has('Which machine here?'), ui.text.slice(0, 600));
    ui.click('No particular one');
  } finally { ui.unmount(); }
  assert.ok(db.training.gyms[0].lines['an4|Standing Lateral Raise (Cable)'].asWritten);
  ui = open(db, block, session);
  try {
    assert.ok(!ui.has('Which machine here?'), 'answered, so it stops asking: ' + ui.text.slice(0, 600));
  } finally { ui.unmount(); }
});

test('a press line left half-moved to dumbbells is tidied: blank leftovers go, logged sets stay', () => {
  const Store = require('../app/store.js');
  const it = 'blk_x_seated_bb_ohp_0_1_w1';
  const set = (id, ex, kg, reps, done) => ({ id, exerciseId: ex, itemId: it, type: 'work', weightKg: kg, reps, done });
  const st = Store.migrate({ training: {
    blocks: [{ id: 'blk_x', name: 'Alberto Nuñez Upper/Lower · Arms & delts', sourceRef: { kind: 'programme', name: 'an4_arms' },
      template: [{ exercises: [{ id: it, exerciseId: 'db_ohp', sourceName: 'Seated Anterior Delt Press', target: { sets: 3 } }] }] }],
    logs: [{ id: 'l', blockId: 'blk_x', sets: [
      set('a', 'db_ohp', 25, 9, true), set('b', 'db_ohp', 25, 10, true), set('c', 'db_ohp', 27.5, 6, true),
      set('d', 'db_ohp', 0, null, false), set('e', 'db_ohp', 0, null, false), set('f', 'seated_bb_ohp', 0, null, false),
      { id: 'g', exerciseId: 'cable_curl', itemId: 'blk_x_cable_curl_0_6_w1', weightKg: 0, reps: null, done: false },
    ] }],
  } });
  assert.deepEqual(st.training.logs[0].sets.map(x => x.id), ['a', 'b', 'c', 'g']);
  assert.equal(st.training.blocks[0].name, 'Alberto Nuñez Upper/Lower · Arms and Delts Dominant');
});

test('a line swapped mid-session loses the old movement\'s blank rows, not the sets still to do', () => {
  const Store = require('../app/store.js');
  const at = (ms) => 'st' + ms.toString(36) + 'abcd';
  const t0 = 1796622138701, t1 = t0 + 60000;
  const row = 'b_cable_row_wide_0_5_w1', fly = 'b_lying_reverse_dumbbell_fly_0_4_w1', press = 'b_db_ohp_0_1_w1';
  const st = Store.migrate({ training: { blocks: [], logs: [{ id: 'l', sets: [
    // Swapped to your own machine after the plan's rows were laid out: the plan's blanks are leftovers.
    { id: at(t1), exerciseId: 'cu_mine', itemId: row, weightKg: 40, reps: 10, done: true },
    { id: at(t1 + 1), exerciseId: 'cu_mine', itemId: row, weightKg: 0, reps: null, done: false },
    { id: at(t0), exerciseId: 'cable_row_wide', itemId: row, weightKg: 0, reps: null, done: false },
    { id: at(t1 + 2), exerciseId: 'reverse_pec_deck', itemId: fly, weightKg: 61, reps: 11, done: true },
    { id: at(t0 + 1), exerciseId: 'lying_reverse_dumbbell_fly', itemId: fly, weightKg: 0, reps: null, done: false },
    // One set on the barbell, then the rest on dumbbells: those blanks are the sets still to do.
    { id: at(t0 + 2), exerciseId: 'seated_bb_ohp', itemId: press, weightKg: 60, reps: 8, done: true },
    { id: at(t1 + 3), exerciseId: 'db_ohp', itemId: press, weightKg: 0, reps: null, done: false },
  ] }] } });
  assert.deepEqual(st.training.logs[0].sets.map(x => x.exerciseId),
    ['cu_mine', 'cu_mine', 'reverse_pec_deck', 'seated_bb_ohp', 'db_ohp']);
});

test('a session picked up again runs in the plan\'s order, whatever order its sets were written in', () => {
  const block = T.programmeBlock('an4_arms', { startISO: A.Store.todayISO() });
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const ex = session.exercises.slice().sort((a, b) => a.order - b.order);
  // Written as front raise, press, lateral, triceps, ROW, CURL, then the FLY - the way a swap leaves it.
  const writeOrder = [0, 1, 2, 3, 5, 6, 4];
  db.training.logs.push({ id: 'l1', sessionId: session.id, blockId: block.id, dateISO: A.Store.todayISO(),
    sets: writeOrder.map((i, n) => ({ id: 's' + n, exerciseId: ex[i].exerciseId, itemId: ex[i].id, type: 'work', weightKg: 10, reps: 10, done: true })) });
  const ui = open(db, block, session);
  try {
    const at = (name) => ui.text.indexOf(name);
    const names = ex.map(e => e.sourceName);
    for (let i = 1; i < names.length; i++) assert.ok(at(names[i - 1]) < at(names[i]), names[i - 1] + ' before ' + names[i] + ': ' + ui.text.slice(0, 700));
  } finally { ui.unmount(); }
});

test('his sissy squat is 1+, as many as there are: shown, prefilled and progressed that way', () => {
  const t = T.programmeOf('an4_quad').template.flatMap(d => d.exercises).find(e => e.sourceName === 'Sissy Squat').target;
  assert.equal(T.repLabel(t), '1+');
  assert.equal(T.repAim(t), null, 'no top to aim a placeholder at');
  // No top, so the weight never jumps: the job is one more rep than last time.
  const p = T.progressExercise(t, [{ done: true, weightKg: 0, reps: 14 }, { done: true, weightKg: 0, reps: 12 }], T.byId('sissy_squat'), {});
  assert.equal(p.action, 'reps');
  const m = T.progressExercise(t, [{ done: true, weightKg: 10, reps: 14 }], T.byId('sissy_squat'), { style: 'minmax' });
  assert.equal(m.action, 'reps');
  assert.equal(m.weightKg, 10);
  // Given a top by hand, it is a range like any other.
  const s = { exercises: [{ id: 'x', exerciseId: 'sissy_squat', target: Object.assign({}, t) }] };
  assert.ok(!T.setExerciseTarget(s, 'x', { repHigh: 12 }).maxReps);
  // A block already running takes it, a range you set yourself is left.
  const Store = require('../app/store.js');
  const line = (lo, hi, note) => ({ sourceName: 'Sissy Squat', exerciseId: 'sissy_squat', target: { sets: 2, repLow: lo, repHigh: hi, rir: 1, rirLast: 0 }, planNote: note });
  const st = Store.migrate({ training: { blocks: [{ id: 'b', name: 'x', sourceRef: { kind: 'programme', name: 'an4_arms' }, sessions: [{ id: 's', exercises: [
    line(8, 15, 'On hack squat or as done in video. 1 second hold in stretched position. Written as reps to failure; the 8-15 range is ours, as a guide.'),
    line(10, 12, 'mine'),
  ] }] }] } });
  const [a, b] = st.training.blocks[0].sessions[0].exercises;
  assert.deepEqual([a.target.repLow, a.target.repHigh, a.target.maxReps], [1, null, true]);
  assert.equal(a.planNote, 'On hack squat or as done in video. 1 second hold in stretched position.');
  assert.deepEqual([b.target.repLow, b.target.repHigh, !!b.target.maxReps], [10, 12, false]);
});
