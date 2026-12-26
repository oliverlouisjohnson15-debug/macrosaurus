'use strict';
// Switching programme: one tap from Train, what you have run before is startable, and Undo puts it back.
const { test } = require('node:test');
const assert = require('node:assert');
const { app, mount, accountWith } = require('./helpers/app.js');

const A = app();
const T = A.Training;
const today = () => A.Store.todayISO();
const back = (n) => { const d = new Date(today() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

function account() {
  const now = T.programmeBlock('qp3', { startISO: today() });
  const db = accountWith(now);
  db.training.blocks = [];
  db.training.logs = [];
  const add = (b, days, logged) => {
    b.archived = true; db.training.blocks.push(b);
    if (logged) db.training.logs.push({ id: 'log' + b.id, blockId: b.id, sessionId: b.sessions[0].id, dateISO: back(days), endedAt: back(days) + 'T10:00:00Z', sets: [] });
  };
  add(T.programmeBlock('qp5', { startISO: back(40) }), 38, true);
  add(T.programmeBlock('mac4', { startISO: back(80) }), 78, false);            // started by mistake: never logged
  const own = T.programmeBlock('bb5', { startISO: back(60), name: 'Garage plan' });
  own.sourceRef = null; add(own, 58, true);
  db.training.blocks.push(now);
  return { db, now, own };
}
function tab(db) {
  const toasts = [];
  const ui = mount(A.TrainTab, { db, update(fn) { fn(db); }, showToast: (m, l, f) => toasts.push({ m, l, f }), isPremium: true, onUpgrade() {}, onFocusMode() {} });
  return { ui, toasts };
}
const running = (db) => db.training.blocks.filter(b => !b.archived);

test('Switch is on Train itself, and the list says what is running, run before and new', () => {
  const { db } = account(), { ui } = tab(db);
  try {
    ui.clickEl(ui.host.querySelector('[aria-label="Switch programme"]'));
    const at = (w) => ui.text.indexOf(w);
    assert.ok(at('Running now') >= 0 && at('Running now') < at('Run before') && at('Run before') < at('New to you'), ui.text.slice(0, 500));
    assert.ok(at('Garage plan') > at('Run before') && at('Garage plan') < at('New to you'), 'one we do not list is still there');
    assert.ok(at('Express Four') > at('New to you'), 'started and never logged is not run before');
    assert.equal(ui.text.split('Upper Lower PPL').length, 2, 'each programme is listed once');
  } finally { ui.unmount(); }
});

test('switching says what it replaces, and Undo puts the old one back and leaves no trace', () => {
  const { db, now } = account(), { ui, toasts } = tab(db);
  try {
    ui.clickEl(ui.host.querySelector('[aria-label="Switch programme"]'));
    ui.click('Upper Lower PPL');
    assert.ok(ui.has('Takes over from ' + now.name), ui.text.slice(-400));
    ui.click('Switch to this');
    assert.equal(running(db).length, 1);
    const fresh = running(db)[0];
    assert.equal(fresh.sourceRef.name, 'qp5');
    assert.equal(toasts[0].l, 'Undo');
    toasts[0].f();
    assert.deepEqual(running(db).map(b => b.id), [now.id]);
    assert.ok(!db.training.blocks.some(b => b.id === fresh.id));
    assert.ok(db.deleted && db.deleted[fresh.id], 'tombstoned, or another device would bring it back');
  } finally { ui.unmount(); }
});

test('one of your own runs again as a fresh copy, so the old log is not counted as this run', () => {
  const { db, own } = account(), { ui } = tab(db);
  try {
    ui.clickEl(ui.host.querySelector('[aria-label="Switch programme"]'));
    ui.click('Garage plan').click('Switch to this');
    const b = running(db)[0];
    assert.equal(b.name, 'Garage plan');
    assert.notEqual(b.id, own.id);
    assert.equal(b.startISO, today());
    const ids = new Set(own.sessions.map(s => s.id));
    assert.ok(b.sessions.length && !b.sessions.some(s => ids.has(s.id)), 'new session ids');
    assert.deepEqual(T.weekSessions(b, 1).map(s => s.exercises.map(e => e.exerciseId)), T.weekSessions(own, 1).map(s => s.exercises.map(e => e.exerciseId)), 'the same lifts');
  } finally { ui.unmount(); }
});

test('Saved programmes can start one you have run before', () => {
  const { db, own } = account();
  let again = null;
  const ui = mount(A.BlockList, { db, update(fn) { fn(db); }, showToast() {}, onBack() {}, onOpen() {}, onNew() {}, onCoverage() {}, onReview() {}, onStart() {}, onRunAgain: (b) => { again = b.id; } });
  try {
    ui.clickEl(ui.host.querySelector('[aria-label="Run Garage plan again"]'));
    assert.equal(again, own.id);
  } finally { ui.unmount(); }
});
