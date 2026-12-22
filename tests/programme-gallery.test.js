'use strict';
// The programmes as the Train tab's front door: a filterable grid of cards, each opening a preview of
// its whole week, with one button to start it.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');

const A = app();
const T = A.Training;

function emptyAccount() {
  const db = accountWith();
  db.training.blocks = [];
  return db;
}

test('every shipped programme has a card, and a card opens the whole week', () => {
  let picked = null, custom = null;
  const ui = mount(A.ProgrammeGallery, { db: emptyAccount(), onStart: (k, iso) => { picked = [k, iso]; }, onCustomise: (k) => { custom = k; } });
  try {
    // One card per family: a programme with versions is one card, named for the family.
    for (const f of T.programmeFamilies()) {
      const c = f.family || T.programmeOf(f.id);
      assert.ok(ui.has(c.name) && ui.has(c.type), c.name + ' says its name and what it is: ' + ui.text.slice(0, 300));
      assert.ok(ui.has('by ' + c.author), c.name + ' says whose it is');
    }
    ui.click('Upper Lower PPL');
    assert.ok(ui.has('Lower') && ui.has('Quad focus'), 'the preview lists the days and what each is for: ' + ui.text.slice(0, 300));
    assert.ok(ui.has('Pendulum squat or Back squat'), 'and says an either/or line is one');
    assert.ok(ui.has('4 × 8-12') || ui.has('4 × 8–12'), 'with the written set counts: ' + ui.text.slice(-600));
    ui.click('Start this programme');
    assert.ok(ui.findEl('Next: your days'), 'one question - when - before the days');
    ui.clickEl(ui.findEl('Next: your days'));
    assert.deepEqual(picked, ['qp5', A.Store.todayISO()], 'starting it hands over the programme and the day');
    assert.equal(custom, null);
  } finally { ui.unmount(); }
});

test('the filters narrow the grid and All brings everything back', () => {
  const ui = mount(A.ProgrammeGallery, { db: emptyAccount(), onStart() {}, onCustomise() {} });
  try {
    ui.click('4 days');
    assert.ok(ui.has('Express Four'));
    assert.ok(!ui.has('Foundation Five'), 'five-day plans are filtered out');
    ui.click('Machines');
    assert.ok(ui.has('Machine Shop') && !ui.has('Express Four'));
    ui.click('All');
    for (const p of T.PROGRAMMES) assert.ok(ui.has(p.type), p.name);
  } finally { ui.unmount(); }
});

test('Push Pull Legs is the author\'s own three days, plus the hinge from the day it drops', () => {
  const five = T.programmeOf('qp5'), three = T.programmeOf('qp3');
  const day = (p, n) => p.template.find(d => d.name === n).exercises;
  assert.deepEqual(three.template.map(d => [d.name, d.dayOfWeek]), [['Push', 0], ['Pull', 2], ['Legs', 4]]);
  assert.deepEqual(day(three, 'Push'), day(five, 'Push'));
  assert.deepEqual(day(three, 'Pull'), day(five, 'Pull'));
  const rdl = day(five, 'Lower').find(e => e.exerciseId === 'rdl');
  assert.deepEqual(day(three, 'Legs').filter(e => e.exerciseId === 'rdl'), [rdl]);
  assert.deepEqual(day(three, 'Legs').filter(e => e.exerciseId !== 'rdl'), day(five, 'Legs'));
});

test('three days a week finds Push Pull Legs, and it starts', () => {
  let picked = null;
  const ui = mount(A.ProgrammeGallery, { db: emptyAccount(), onStart: (k, iso) => { picked = [k, iso]; }, onCustomise() {} });
  try {
    ui.click('3 days');
    assert.ok(ui.has('Push Pull Legs') && !ui.has('Express Four') && !ui.has('Upper Lower PPL'), ui.text.slice(0, 300));
    ui.click('Push Pull Legs');
    ui.click('Start this programme');
    ui.clickEl(ui.findEl('Next: your days'));
    assert.deepEqual(picked, ['qp3', A.Store.todayISO()]);
  } finally { ui.unmount(); }
});

test('every programme says who it is for', () => {
  for (const p of T.PROGRAMMES) {
    const s = T.programmeSummary(p.key);
    assert.ok(s.about && s.about.length > 40, p.name + ' needs an about line');
    assert.ok(s.setting, p.name + ' needs a setting');
  }
});

test('starting a programme from Train saves it running and asks which days', () => {
  const db = emptyAccount();
  const ui = mount(A.TrainTab, { db, update(fn) { fn(db); }, showToast() {}, isPremium: true, onUpgrade() {}, onFocusMode() {} });
  try {
    ui.click('Foundation Five');
    ui.clickEl(ui.findEl('Start this programme'));
    ui.clickEl(ui.findEl('Next: your days'));
    const live = db.training.blocks.filter(b => !b.archived);
    assert.equal(live.length, 1, 'one running block');
    assert.equal(live[0].sourceRef.name, 'mac5');
    assert.equal(live[0].startISO, A.Store.todayISO());
    assert.ok(ui.has('Which days?'), 'straight to the days: ' + ui.text.slice(0, 200));
  } finally { ui.unmount(); }
});

test('a movement page leads with its best numbers and how to do it, with dates written out', () => {
  const { render } = require('./helpers/app.js');
  const db = accountWith(T.programmeBlock('qp5', { startISO: A.Store.todayISO() }));
  db.training.logs = [{
    id: 'x1', dateISO: '2026-03-05', blockId: null, sessionId: null, name: 'Legs A',
    startedAt: '2026-03-05T10:00:00Z', endedAt: '2026-03-05T11:00:00Z',
    sets: [{ exerciseId: 'seated_leg_curl', setIndex: 0, type: 'work', weightKg: 40, reps: 12, rir: 0, done: true }],
  }];
  const r = render(A.ExerciseDetail, { db, update() {}, showToast() {}, exerciseId: 'seated_leg_curl', onBack() {}, onMerged() {} });
  assert.ok(r.has('Best est. 1RM') && r.has('Best set'), 'the records: ' + r.text.slice(0, 300));
  assert.ok(r.has('How to do it') && r.has('stretch-biased curl'), 'and the form cue');
  assert.ok(r.has('5 Mar') && !r.has('2026-03-05'), 'a written date, never a raw ISO one');
});

test('a community programme runs as its author wrote it, started the same way as ours', () => {
  const src = T.programmeBlock('mac5', {});
  const pub = { id: 'p1', title: 'Strength Base', author_name: 'Sam Lee', days_per_week: 5, split: 'upper_lower', total_sets: 40, runs: 3, template: T.templateOf(src) };
  const db = accountWith(null);
  db.training.blocks = [];
  let started = null;
  const ui = mount(A.SharedBlockPreview, { db, pub, onBack() {}, onAdopt() {}, onStartBlock: (b) => { started = b; }, onSaveBlock() {} });
  try {
    assert.ok(ui.has('Shared by Sam Lee') && ui.has('3 running it'), 'credited: ' + ui.text.slice(0, 300));
    assert.ok(ui.has('as they wrote it'), 'and says so');
    assert.ok(!ui.has('Yours starts at'), 'no re-periodising onto our landmarks');
    ui.click('Start this programme');
    ui.clickEl(ui.findEl('Next: your days'));
  } finally { ui.unmount(); }
  assert.ok(started, 'it started');
  assert.equal(started.shape, 'as-written');
  assert.equal(started.startISO, A.Store.todayISO());
  const want = src.sessions.filter(s => s.week === 1).flatMap(s => s.exercises.map(e => e.target.sets));
  const got = started.sessions.filter(s => s.week === 1).flatMap(s => s.exercises.map(e => e.target.sets));
  assert.deepEqual(got, want, 'the author\'s set counts, untouched');
});

