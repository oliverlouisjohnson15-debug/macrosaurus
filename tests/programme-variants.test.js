'use strict';
// Programme families: one plan that comes in versions (Alberto Nuñez's upper/lower in four
// emphases), shown as one card, picked in the preview, and run one version after another.
// See design-plans/40-programme-variants.md.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');
const SRC = require('./fixtures/alberto-nunez-upper-lower.json');

const A = app();
const T = A.Training;

const KEYS = { 'Arms and Delts Dominant': 'an4_arms', 'Chest and Back Dominant': 'an4_chest', 'Quad Dominant': 'an4_quad', 'Glute-Ham Dominant': 'an4_glute' };

function emptyAccount() {
  const db = accountWith();
  db.training.blocks = [];
  return db;
}

// ---- the transcription -------------------------------------------------------------------------

test('every version is Alberto\'s week as written: movement, order, sets, reps, effort and notes', () => {
  assert.equal(SRC.variations.length, 4);
  for (const v of SRC.variations) {
    const p = T.programmeOf(KEYS[v.name]);
    assert.ok(p, v.name + ' ships');
    assert.equal(p.author, 'Alberto Nuñez');
    assert.equal(p.family, 'an4');
    assert.deepEqual(p.template.map(d => d.name), v.days.map(d => d.name), v.name + ': the days, in his order');
    assert.deepEqual(p.template.map(d => d.dayOfWeek), [0, 1, 3, 4], 'his Mon, Tue, Thu, Fri');
    v.days.forEach((d, di) => {
      const mine = p.template[di].exercises;
      assert.deepEqual(mine.map(e => e.sourceName), d.exercises.map(e => e.name), v.name + ' / ' + d.name + ': the movements, in order');
      d.exercises.forEach((e, i) => {
        const t = mine[i].target, at = v.name + ' / ' + d.name + ' / ' + e.name;
        assert.equal(t.sets, e.sets, at + ': sets');
        if (e.repsType === 'reps_range') assert.deepEqual([t.repLow, t.repHigh], [e.repLow, e.repHigh], at + ': reps');
        else {
          assert.ok(t.maxReps && t.repLow === 1 && t.repHigh == null, at + ': reps to max, as he wrote it');
          assert.equal(T.repLabel(t), '1+', at + ': read as 1+');
        }
        // RPE 10 = nothing left; a range is first set at the low end, last at the top.
        const [lo, hi] = Array.isArray(e.rpe) ? e.rpe : [e.rpe, e.rpe];
        assert.deepEqual([t.rir, t.rirLast], [10 - lo, 10 - hi], at + ': effort');
        if (e.notes) assert.ok(mine[i].planNote.toLowerCase().startsWith(e.notes.toLowerCase().replace(/\.$/, '')), at + ': his note, word for word');
        e.alternatives.forEach(a => assert.ok(mine[i].alts.length && T.byId(mine[i].alts[0]), at + ': his alternative ' + a + ' comes first'));
      });
    });
  }
});

test('four weeks of it prescribe what his week does, every week', () => {
  for (const key of Object.values(KEYS)) {
    const b = T.programmeBlock(key);
    assert.equal(b.weeks, 4);
    const sig = (w) => T.weekSessions(b, w).map(s => s.exercises.map(e => [e.exerciseId, e.target.sets, e.target.repLow, e.target.rir, e.target.rirLast].join('|')).join(',')).join('/');
    assert.equal(sig(4), sig(1), key);
    assert.equal(T.weekSessions(b, 1).reduce((a, s) => a + s.exercises.reduce((x, e) => x + e.target.sets, 0), 0), T.programmeSummary(key).sets);
  }
  assert.deepEqual(Object.values(KEYS).map(k => T.programmeSummary(k).sets), [51, 53, 48, 50]);
});

// ---- the family --------------------------------------------------------------------------------

test('a family is one entry with its versions in order; everything else is a family of one', () => {
  const fams = T.programmeFamilies();
  const an4 = fams.find(f => f.id === 'an4');
  assert.deepEqual(an4.keys, ['an4_arms', 'an4_chest', 'an4_quad', 'an4_glute']);
  assert.equal(an4.family.name, 'Alberto Nuñez Upper/Lower');
  for (const f of fams.filter(x => x.id !== 'an4')) {
    assert.deepEqual(f.keys, [f.id], f.id + ' stands alone');
    assert.equal(T.familyOf(f.id), null);
  }
  assert.equal(fams.reduce((a, f) => a + f.keys.length, 0), T.PROGRAMMES.length, 'no programme lost or shown twice');
  assert.equal(T.familyOf('an4_quad').id, 'an4', 'found from a version as well as from the family');
});

test('what a version changes is read off the plans: the extra set and the added line', () => {
  const quad = T.variantDiff('an4_quad');
  assert.deepEqual(quad['Quad Dominant Leg Press'], { added: false, extra: 1 });
  assert.deepEqual(quad['Quad Dominant Split Squat'], { added: true, extra: 0 });
  assert.equal(quad['Seated Leg Curl'], undefined, 'a line every version runs the same is not marked');
  assert.deepEqual(T.variantDiff('an4_chest')['Standing Chest Fly (Cable)'], { added: true, extra: 0 });
  assert.deepEqual(T.variantDiff('an4_glute')['Glute Medius Kickback (Cable)'], { added: true, extra: 0 });
  assert.deepEqual(T.variantDiff('mac5'), {}, 'a programme with no versions changes nothing');
});

test('the next block runs the next version, round in a circle', () => {
  assert.equal(T.nextVariant('an4_arms').key, 'an4_chest');
  assert.equal(T.nextVariant('an4_glute').key, 'an4_arms');
  assert.equal(T.nextVariant('mac5'), null);
});

test('the preview opens on the version that fits: the priority you chose, else what you were short of', () => {
  assert.equal(T.suggestVariant('an4', { blocks: [] }), null, 'nothing known, nothing suggested');
  const old = T.programmeBlock('mac5', { startISO: '2026-01-05' });
  old.priority = 'ha';
  const s = T.suggestVariant('an4', { blocks: [old] });
  assert.deepEqual([s.key, s.reason, s.muscle], ['an4_glute', 'priority', 'ha']);
  // No priority: the version whose muscles the last block gave least of what they need.
  const legless = T.programmeBlock('mac5', { startISO: '2026-02-02' });
  legless.sessions.forEach(x => { x.exercises = x.exercises.filter(e => (T.byId(e.exerciseId).primary || []).indexOf('qu') === -1); });
  const v = T.suggestVariant('an4', { blocks: [legless] });
  assert.equal(v.key, 'an4_quad');
  assert.equal(v.reason, 'volume');
});

// ---- the screens -------------------------------------------------------------------------------

test('the gallery shows the family as one card that names its versions', () => {
  const ui = mount(A.ProgrammeGallery, { db: emptyAccount(), onStart() {}, onCustomise() {} });
  try {
    assert.ok(ui.has('Alberto Nuñez Upper/Lower') && ui.has('by Alberto Nuñez'), ui.text.slice(0, 400));
    assert.ok(ui.has('4 versions: arms, chest, quads, glutes'));
    assert.ok(ui.has('48-53 sets/wk'), 'the range across versions');
    assert.ok(!ui.has('Universe Quads'), 'not four near-identical cards');
    ui.click('4 days');
    assert.ok(ui.has('Alberto Nuñez Upper/Lower'), 'the days filter finds it');
  } finally { ui.unmount(); }
});

test('searching for an emphasis finds the family', () => {
  const ui = mount(A.ProgrammeGallery, { db: emptyAccount(), onStart() {}, onCustomise() {} });
  try {
    const input = ui.host.querySelector('input[type="search"]');
    ui.type(input, 'glutes');
    assert.ok(ui.has('Alberto Nuñez Upper/Lower'), ui.text.slice(0, 300));
    assert.ok(!ui.has('Express Four'));
  } finally { ui.unmount(); }
});

test('picking a version swaps the whole week, marks what it changes, and starts that version', () => {
  let picked = null;
  const ui = mount(A.ProgrammeGallery, { db: emptyAccount(), onStart: (k, iso) => { picked = [k, iso]; }, onCustomise() {} });
  try {
    ui.click('4 versions');
    assert.ok(ui.has('What do you want to bring up?'), ui.text.slice(0, 400));
    assert.ok(ui.has('51 sets a week'), 'opens on the first version with nothing to go on');
    ui.click('Quad Dominant');
    assert.ok(ui.has('48 sets a week') && ui.has('Quad day opens the week'), ui.text.slice(0, 600));
    assert.ok(ui.has('Quad Dominant Split Squat') && ui.has('added'), 'the added line, in his words, marked');
    assert.ok(ui.has('Hip Dominant Leg Press') && !ui.has('Wide-stance leg press'), 'every line as Alberto wrote it');
    assert.ok(ui.has('+1 set'), 'and the extra sets');
    ui.click('Start Quad Dominant');
    assert.ok(ui.has('Alberto Nuñez Upper/Lower · Quad Dominant'), 'the start sheet confirms which version: ' + ui.text.slice(-500));
    ui.clickEl(ui.findEl('Next: your days'));
    assert.deepEqual(picked, ['an4_quad', A.Store.todayISO()]);
  } finally { ui.unmount(); }
});

test('with a priority muscle on record, the preview opens on its version and says why', () => {
  const db = emptyAccount();
  const old = T.programmeBlock('mac5', { startISO: '2026-01-05' });
  old.priority = 'ch';
  old.archived = true;
  db.training.blocks = [old];
  const ui = mount(A.ProgrammeGallery, { db, onStart() {}, onCustomise() {} });
  try {
    ui.click('4 versions');
    assert.ok(ui.has('53 sets a week'), 'chest & back is picked: ' + ui.text.slice(0, 500));
    assert.ok(ui.has('because chest was your priority in Foundation Five'));
  } finally { ui.unmount(); }
});

test('a finished version offers the next one, and the tap starts it', () => {
  const b = T.programmeBlock('an4_arms', { startISO: '2026-01-05' });
  const db = accountWith(b);
  b.startISO = '2026-01-05';
  let started = null;
  const ui = mount(A.TrainHome, {
    db, update(fn) { fn(db); }, showToast() {}, isPremium: true, onUpgrade() {}, block: b, go() {},
    onOpen() {}, onResume() {}, onFreeform() {}, onStartProgramme: (k, iso) => { started = [k, iso]; }, onCustomiseProgramme() {},
  });
  try {
    assert.ok(ui.has('Programme finished'), ui.text.slice(0, 300));
    ui.click('Next: Chest and Back Dominant');
    assert.deepEqual(started, ['an4_chest', A.Store.todayISO()]);
  } finally { ui.unmount(); }
});

test('a line reads as Alberto wrote it until somebody replaces the movement', () => {
  const b = T.programmeBlock('an4_glute');
  const lines = T.weekSessions(b, 1).flatMap(s => s.exercises);
  for (const l of lines) assert.equal(T.lineTitle(b, l), l.sourceName, 'his name for ' + l.exerciseId);
  const press = lines.find(l => l.sourceName === 'Hip Dominant Leg Press');
  assert.equal(T.lineTitle(b, press, null, 'hack_squat'), 'Hip Dominant Leg Press', 'a machine this gym uses keeps his line on top');
  const swapped = Object.assign({}, press, { baseExerciseId: press.exerciseId, exerciseId: 'leg_press' });
  assert.equal(T.lineTitle(b, swapped), 'Leg press', 'and so is a swap');
  // Programmes that do not ask for it keep the library's names, as before.
  const mac = T.programmeBlock('mac5');
  const l0 = T.weekSessions(mac, 1)[0].exercises[0];
  assert.equal(T.lineTitle(mac, l0), T.byId(l0.exerciseId).name);
});

test('the workout names each movement in his words', () => {
  const b = T.programmeBlock('an4_quad', { startISO: A.Store.todayISO() });
  const db = accountWith(b);
  const session = T.weekSessions(b, 1)[0];
  const ui = mount(A.SessionPreview, { db, update() {}, showToast() {}, session, block: b, onBack() {}, onStart() {} });
  try {
    assert.ok(ui.has('Quad Dominant Leg Press') && ui.has('Sissy Squat'), ui.text.slice(0, 500));
    assert.ok(!ui.has('Narrow-stance leg press'));
  } finally { ui.unmount(); }
});
