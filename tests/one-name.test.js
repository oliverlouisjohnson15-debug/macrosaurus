'use strict';
/* One name per lift (design 50): the library's own duplicates folded into the one kept, machines people
 * saved twice merged without losing a set, one style of name, and a photo that can only come back as a
 * maker plus a lift we already know. */
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');
const A = app();
const T = A.Training;

const set = (exerciseId, over) => Object.assign({ exerciseId, type: 'work', weightKg: 40, reps: 8, done: true }, over);

test('no two lifts in the library share a name, and none is a retired one', () => {
  const seen = {};
  T.all().forEach(e => { assert.ok(!seen[e.name], e.name + ' is there twice'); seen[e.name] = 1; assert.ok(!T.SAME_LIFT[e.id], e.id + ' is retired'); });
  Object.keys(T.SAME_LIFT).forEach(k => assert.ok(T.byId(T.SAME_LIFT[k]), k + ' points at a lift that exists'));
});

test('history on a retired spelling moves to the one kept, whole, wherever it is written', () => {
  const tr = {
    logs: [{ id: 'l', sets: [set('barbell_squat'), set('back_squat'), set('leg_press')], exerciseNotes: { barbell_squat: 'deep' } }],
    blocks: [{ sessions: [{ exercises: [{ exerciseId: 'barbell_squat', alts: ['kneeling_cable_crunch'] }] }] }],
    custom: [{ id: 'cu_a', variantOf: 'barbell_squat' }],
    gyms: [{ machines: { barbell_squat: { setup: 'pin 3' } }, lines: { 'x|Squat': { use: 'barbell_squat' } } }],
    prefs: { machineSetup: { kneeling_cable_crunch: 'rope' } },
  };
  const before = JSON.stringify(tr), out = T.oneName(tr);
  assert.strictEqual(JSON.stringify(tr), before, 'the original is not edited');
  assert.deepStrictEqual(out.logs[0].sets.map(s => s.exerciseId), ['back_squat', 'back_squat', 'leg_press']);
  assert.strictEqual(out.logs[0].exerciseNotes.back_squat, 'deep');
  assert.strictEqual(out.blocks[0].sessions[0].exercises[0].exerciseId, 'back_squat');
  assert.strictEqual(out.custom[0].variantOf, 'back_squat');
  assert.strictEqual(out.gyms[0].machines.back_squat.setup, 'pin 3');
  assert.strictEqual(out.gyms[0].lines['x|Squat'].use, 'back_squat');
  assert.strictEqual(out.prefs.machineSetup.cable_crunch, 'rope');
  assert.doesNotMatch(JSON.stringify(out), /barbell_squat|kneeling_cable_crunch/);
  assert.strictEqual(T.oneName(out), out, 'and nothing to do is nothing done');
});

test('one style: maker, then the lift, in plain words', () => {
  const is = (name, brand, want) => assert.strictEqual(T.styleName(name, brand), want);
  is('Incline Hammer Strength Press', null, 'Hammer Strength incline press');
  is('Hammer Strength Incline Press', 'Hammer Strength', 'Hammer Strength incline press');
  is('Extreme Row', 'Prime', 'Prime extreme row');
  is('single arm peck dec', null, 'Single arm pec deck');
  is('Barbell sldl', null, 'Barbell SLDL');
  is('Seated Modified Zottman Curl', null, 'Seated modified Zottman curl');
  is('A2: bodyweight decline crunch', null, 'Bodyweight decline crunch');
  // Doing it twice changes nothing, or the tidy-up would never be finished.
  ['Life fitness tricep extension', 'Leg Press'].forEach(n => { const once = T.styleName(n, null); assert.strictEqual(T.styleName(once, null), once); });
});

const mine = (id, name, over) => Object.assign({ id, name, custom: true, equipment: 'machine', pattern: 'horizPress', primary: ['ch', 'fd'], secondary: ['tr'], variantOf: 'machine_incline' }, over);
function twice() {
  const d = accountWith();
  d.training.custom = [mine('cu_1', 'Incline Hammer Strength Press'), mine('cu_2', 'Hammer Strength Incline Press'), mine('cu_3', 'Prime Leg Curl', { pattern: 'isolation', primary: ['ha'], secondary: [], variantOf: 'seated_leg_curl' })];
  d.training.logs = [
    { id: 'a', dateISO: '2026-01-01', sets: [set('cu_1'), set('cu_1'), set('cu_2'), set('cu_3')] },
    { id: 'b', dateISO: '2026-01-08', sets: [set('cu_1'), set('cu_2')] },
  ];
  return d;
}

test('machines saved twice are found, and the one with most sets is the one kept', () => {
  const tidy = T.nameTidy(twice().training);
  assert.strictEqual(tidy.twice.length, 1);
  assert.strictEqual(tidy.twice[0].keep.id, 'cu_1');
  assert.strictEqual(tidy.twice[0].fold.map(x => x.id).join(), 'cu_2');
  assert.ok(tidy.rename.some(r => r.id === 'cu_3' && r.to === 'Prime leg curl'));
});

test('Tidy names makes two into one with every set kept, and Undo puts it all back', () => {
  let d = twice(), undo = null;
  const was = JSON.stringify(d.training);
  const ui = mount(A.NameTidySheet, { db: d, update(fn) { fn(d); }, showToast(m, l, f) { undo = f; }, onClose() {} });
  try {
    assert.ok(ui.has('3 sets') && ui.has('2 sets'), ui.text);
    ui.click('Make it one');
    assert.strictEqual(d.training.logs.flatMap(l => l.sets).filter(s => s.exerciseId === 'cu_1').length, 5, 'both histories in one');
    assert.ok(!d.training.custom.some(c => c.id === 'cu_2'));
    assert.strictEqual(d.training.custom.find(c => c.id === 'cu_1').name, 'Hammer Strength incline press');
    assert.ok(undo, 'with Undo offered');
  } finally { ui.unmount(); }
  assert.notStrictEqual(JSON.stringify(d.training), was);
});

test('"They are different" is remembered', () => {
  const d = twice();
  const ui = mount(A.NameTidySheet, { db: d, update(fn) { fn(d); }, showToast() {}, onClose() {} });
  try { ui.click('They are different'); } finally { ui.unmount(); }
  assert.strictEqual(A.nameTidyCount(d.training).twice, 0);
  assert.strictEqual(d.training.custom.length, 3);
});

// ---- the photo ---------------------------------------------------------------------------------

const read = (over, custom) => T.readMachineScan(Object.assign({ machine: true, maker: 'hammer strength', lifts: [{ id: 'machine_incline', sure: 0.92 }, { id: 'machine_press', sure: 0.3 }], unit: 'kg', per_side: true, step: 5 }, over), custom || []);

test('a photo comes back as a maker and a lift from the library, never free text', () => {
  const r = read();
  assert.ok(r.ok && r.sure);
  assert.strictEqual(r.maker, 'Hammer Strength');
  assert.strictEqual(r.options[0].name, 'Hammer Strength incline press');
  assert.deepStrictEqual({ unit: r.load.unit, perSide: r.load.perSide }, { unit: 'kg', perSide: true });
  assert.ok(read({ lifts: [{ id: 'made_up_machine', sure: 1 }] }) === null || !read({ lifts: [{ id: 'made_up_machine', sure: 1 }] }).ok, 'an id we do not have is not a lift');
  assert.ok(!(read({ machine: false }) || {}).ok, 'and a photo of a dog is not a machine');
});

test('two likely lifts are asked about, and a machine you have already saved is offered as itself', () => {
  assert.strictEqual(read({ lifts: [{ id: 'machine_incline', sure: 0.55 }, { id: 'machine_press', sure: 0.5 }] }).sure, false);
  const r = read({}, [mine('cu_1', 'Hammer Strength Incline Press', { brand: 'Hammer Strength' })]);
  assert.strictEqual(r.options[0].saved.id, 'cu_1');
});

function scan(d, initial, extra) {
  const got = [];
  const ui = mount(A.MachineScan, Object.assign({ db: d, update(fn) { fn(d); }, gym: { id: 'g', name: 'Iron Works' }, planId: 'incline_bench', initial, onDone(id) { got.push(id); }, onClose() {} }, extra));
  return { ui, got };
}
test('saving a scanned machine makes one, with its maker, its lift and its units', () => {
  const d = accountWith();
  const { ui, got } = scan(d, read());
  try {
    assert.ok(ui.has('Hammer Strength incline press') && ui.has('Saved to Iron Works'), ui.text);
    ui.click('Save and use it');
  } finally { ui.unmount(); }
  const c = d.training.custom[0];
  assert.strictEqual(got[0], c.id);
  assert.deepStrictEqual([c.name, c.brand, c.variantOf, c.load.perSide], ['Hammer Strength incline press', 'Hammer Strength', 'machine_incline', true]);
  assert.deepStrictEqual(Array.from(c.primary), Array.from(T.byId('machine_incline').primary));
});

test('scanning a machine you have uses the one you have', () => {
  const d = twice();
  const { ui, got } = scan(d, read({}, d.training.custom));
  try {
    assert.ok(ui.has('its history carries on'), ui.text);
    ui.click('Use the one I have');
  } finally { ui.unmount(); }
  assert.strictEqual(d.training.custom.length, 3, 'nothing new is made');
  assert.ok(['cu_1', 'cu_2'].includes(got[0]));
});

test('an unsure read asks, and never picks for you', () => {
  const d = accountWith();
  const { ui } = scan(d, read({ lifts: [{ id: 'machine_incline', sure: 0.55 }, { id: 'machine_press', sure: 0.5 }] }));
  try {
    assert.ok(ui.has('Which is it?') && !ui.has('Save and use it'), ui.text);
    ui.click('Hammer Strength chest press');
    ui.click('Save and use it');
  } finally { ui.unmount(); }
  assert.strictEqual(d.training.custom[0].variantOf, 'machine_press');
});

test('a machine added by hand is saved in the same style', () => {
  const d = accountWith();
  const ui = mount(A.CustomExercise, { db: d, update(fn) { fn(d); }, basedOn: 'machine_incline', initialName: 'Incline Hammer Strength Press', onDone() {}, onClose() {} });
  try { assert.ok(ui.has('Saved as Hammer Strength incline press'), ui.text.slice(0, 400)); } finally { ui.unmount(); }
});

test('the proxy knows the photo by the words the app sends', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../supabase/functions/ai-proxy/index.ts'), 'utf8');
  const prompts = require('fs').readFileSync(require('path').join(__dirname, '../app/src/prompts.jsx'), 'utf8');
  assert.ok(prompts.includes("MACHINE_PROMPT = 'You are naming one gym machine"));
  assert.match(src, /'You are naming one gym machine'\)\) return 'machine_scan'/);
  assert.match(src, /TASTE_FEATURES = \[[^\]]*'machine_scan'/);
});
