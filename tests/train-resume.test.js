'use strict';
/* Getting back INTO a session.
 *
 * Three reports from one account, all of them the same shape: the button that begins a session did
 * nothing, walking out of a session part-way looked like it had ended the whole thing, and a session
 * already logged could only be deleted. These are the regressions for the three.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const { app, render, mount, accountWith, React } = require('./helpers/app.js');
const S = require('./helpers/session.js');

const A = app();
const T = A.Training;
const minmax = () => T.generateBlock({ style: 'minmax', shape: 'minmax6', weeks: 6, daysPerWeek: 5, sessionMinutes: 60 });
const shift = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

// A log against a session, as the player writes one: sets first, `endedAt` only once you finish.
function logFor(session, opts) {
  const o = opts || {};
  const sets = (session.exercises || []).slice(0, o.movements || 1).reduce((a, e, i) => a.concat(
    Array.from({ length: 2 }, (_, si) => ({
      exerciseId: e.exerciseId, itemId: e.id, setIndex: si, type: 'work',
      weightKg: 60, reps: 8, rir: 1, done: true,
    }))), []);
  return {
    id: o.id || 'log_' + session.id, dateISO: o.dateISO || A.Store.todayISO(),
    blockId: o.blockId || null, sessionId: session.id, name: session.name,
    // Dated with the session it belongs to: a log from Tuesday was started on Tuesday, and the
    // midnight-carry rule reads this to decide whether a session is still going.
    startedAt: o.startedAt || new Date(Date.parse((o.dateISO || A.Store.todayISO()) + 'T00:30:00Z')).toISOString(),
    endedAt: o.endedAt || null, sets: sets,
  };
}

// ---- 1. the button that starts a session -------------------------------------------------------

test('starting a session on an account with two gyms asks which one, from the preview screen', () => {
  // `startSession` puts the start on hold and waits for the answer. The picker that asks was
  // rendered beside the HOME screen only, so from the preview - which is where the button that
  // begins a session actually lives - the tap set some state and drew nothing. Nothing happened,
  // twice: "Start" and "Carry on with it" are the same call.
  const block = minmax();
  const db = accountWith(block);
  db.training.gyms = [
    { id: 'g1', name: 'Home', equipment: ['db'] },
    { id: 'g2', name: 'The gym', equipment: ['bb', 'db', 'machine'] },
  ];
  db.training.prefs.currentGymId = 'g1';
  const ui = mount(A.TrainTab, {
    db, update() {}, showToast() {}, isPremium: true, onUpgrade() {}, onFocusMode() {},
  });
  try {
    ui.click('Change').click('See or edit the session');
    assert.ok(ui.has('movements'), 'the preview opened: ' + ui.text.slice(0, 200));
    ui.click('Start ' + block.sessions[0].name.split(' - ')[0]);
    assert.ok(ui.has('Where are you training?'),
      'the gym question has to be drawn on whatever screen asked it: ' + ui.text.slice(0, 300));
  } finally { ui.unmount(); }
});

test('one gym, or none, and the session starts without being asked anything', () => {
  const block = minmax();
  const db = accountWith(block);
  let started = null;
  const ui = mount(A.TrainTab, {
    db, update() {}, showToast() {}, isPremium: true, onUpgrade() {},
    onFocusMode(on) { if (on) started = true; },
  });
  try {
    ui.click('Start ' + block.sessions[0].name.split(' - ')[0]);
    assert.ok(!ui.has('Where are you training?'), 'nothing to choose between, so nothing to ask');
    assert.ok(started, 'it went straight into the session');
  } finally { ui.unmount(); }
});

test('starting straight from the Next card asks about the gym too', () => {
  const block = minmax();
  const db = accountWith(block);
  db.training.gyms = [
    { id: 'g1', name: 'Home', equipment: ['db'] },
    { id: 'g2', name: 'The gym', equipment: ['bb', 'db', 'machine'] },
  ];
  db.training.prefs.currentGymId = 'g1';
  const ui = mount(A.TrainTab, {
    db, update() {}, showToast() {}, isPremium: true, onUpgrade() {}, onFocusMode() {},
  });
  try {
    ui.click('Start ' + block.sessions[0].name.split(' - ')[0]);
    assert.ok(ui.has('Where are you training?'), ui.text.slice(0, 300));
  } finally { ui.unmount(); }
});

// ---- 2. a session you walked out of ------------------------------------------------------------

// How much of the week is left, which the Programme page says.
function left(db, block) {
  const ui = mount(A.TrainHome, { db, update() {}, showToast() {}, isPremium: true, onUpgrade() {}, block, onOpen() {}, go() {} });
  try { return ui.click('Programme').text; } finally { ui.unmount(); }
}

test('a session started and not finished is still yours to carry on with', () => {
  // The log row is written on the first tick. Every reader treated the existence of one as "done",
  // so leaving mid-session ticked the day off, moved the week on and left no way back in.
  const block = minmax();
  const db = accountWith(block);
  const first = T.weekSessions(block, 1)[0];
  db.training.logs = [logFor(first, { blockId: block.id })];
  const r = render(A.TrainHome, {
    db, update() {}, showToast() {}, isPremium: true, onUpgrade() {}, block, onOpen() {}, go() {},
  });
  assert.ok(r.has('In progress'), 'it says so: ' + r.text.slice(0, 400));
  assert.ok(r.has('Carry on with ' + first.name.split(' - ')[0]), 'and the button goes back into it');
  assert.ok(/In progress ?2 of \d+ sets/.test(r.text), 'with what is already saved: ' + r.text.slice(0, 300));
  // It is NOT one of the week's finished sessions.
  const total = T.weekSessions(block, 1).length;
  assert.ok(left(db, block).indexOf(total + ' of ' + total + ' sessions left') >= 0, 'and the week has not ticked itself off');
});

test('a finished session is done, and so is one left behind on an earlier day', () => {
  const block = minmax();
  const db = accountWith(block);
  const week = T.weekSessions(block, 1);
  db.training.logs = [
    logFor(week[0], { blockId: block.id, endedAt: new Date().toISOString() }),
    // No `endedAt`, but yesterday's. Logs written before the field existed have none either, and a
    // session you abandoned on Tuesday must not reopen itself every day for the rest of the week.
    logFor(week[1], { blockId: block.id, dateISO: shift(A.Store.todayISO(), -1) }),
  ];
  const r = render(A.TrainHome, {
    db, update() {}, showToast() {}, isPremium: true, onUpgrade() {}, block, onOpen() {}, go() {},
  });
  assert.ok(!r.has('In progress'), 'nothing is open: ' + r.text.slice(0, 400));
  assert.ok(left(db, block).indexOf((week.length - 2) + ' of ' + week.length + ' sessions left') >= 0, 'both count as done');
});

test('the preview does not promise to pick up a session it would restart', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  db.training.logs = [logFor(session, { blockId: block.id, dateISO: shift(A.Store.todayISO(), -9), endedAt: new Date().toISOString() })];
  const r = render(A.SessionPreview, {
    db, update() {}, showToast() {}, session, block, onBack() {}, onStart() {},
  });
  assert.ok(r.has('logs a new session against today'), 'said plainly: ' + r.text.slice(0, 400));
  assert.ok(!r.has('Carry on with it'), 'because carrying on is not what that button would do');
});

// ---- 3. a session already logged ---------------------------------------------------------------

test('history opens a session rather than only offering to delete it', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  db.training.logs = [logFor(session, { blockId: block.id, dateISO: shift(A.Store.todayISO(), -5), endedAt: new Date().toISOString() })];
  let opened = null;
  const ui = mount(A.TrainHistory, {
    db, update() {}, onBack() {}, onOpenExercise() {}, onOpenSession(l) { opened = l; },
  });
  try {
    // No tabs any more - History does one job, and the whole ROW is the way in rather than a button
    // on a card. What has to stay true is that a logged session can be reopened at all: it was once
    // a receipt with nothing but Delete under it, which is the regression this test exists for.
    assert.ok(ui.has(session.name.split(' - ')[0]), 'the session is listed: ' + ui.text.slice(0, 300));
    ui.click(session.name.split(' - ')[0]);
  } finally { ui.unmount(); }
  assert.ok(opened && opened.sessionId === session.id, 'and it hands over the log that was tapped');
});

test('a session opened from history is edited on its own day, not moved to today', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const then = shift(A.Store.todayISO(), -5);
  db.training.logs = [logFor(session, { blockId: block.id, dateISO: then, endedAt: new Date().toISOString() })];
  const ui = mount(A.SessionPlayer, {
    db, update(fn) { fn(db); }, showToast() {},
    sessionId: session.id, blockId: block.id, openLogId: db.training.logs[0].id, onExit() {},
  });
  try {
    assert.ok(ui.has('Editing'), 'the screen says what it is: ' + ui.text.slice(0, 200));
    // The clock lives in the options sheet, so this has to open it to be worth anything: a session
    // being corrected never counts minutes from the moment you opened it.
    S.all(ui);
    assert.ok(!/min left|min in/.test(ui.text), 'no clock on a session that finished days ago');
    S.press(ui, 'Close');
    ui.click('Do one more set');
  } finally { ui.unmount(); }
  const out = db.training.logs.filter(l => l.sessionId === session.id);
  assert.equal(out.length, 1, 'the edit goes into the session that was opened, not a new one');
  assert.equal(out[0].dateISO, then, 'and it stays on the day the work was actually done');
});

// ---- 4. the session that is not in the plan -----------------------------------------------------

test('the empty-session link actually starts an empty session', () => {
  // It set a piece of component state that nothing rendered. Tapping it did nothing whatsoever,
  // which is the same symptom as the gym question and a different cause.
  const block = minmax();
  const db = accountWith(block);
  let freeform = false;
  const ui = mount(A.TrainHome, {
    db, update() {}, showToast() {}, isPremium: true, onUpgrade() {}, block,
    onOpen() {}, onFreeform() { freeform = true; }, go() {},
  });
  try {
    // One tap: nothing is saved until a set is, so there is nothing to confirm.
    ui.click('Programme').click('Empty session');
  } finally { ui.unmount(); }
  assert.ok(freeform, 'and then starts one');
});

test('a second empty session in one day is its own session', () => {
  // Empty sessions have no plan to be "the same session" as, so the runner matched them on the date
  // alone: log a bit of arms at lunchtime, finish it, start something in the evening and you were
  // handed the lunchtime session back.
  const db = accountWith(minmax());
  db.training.logs = [{
    id: 'log_am', dateISO: A.Store.todayISO(), blockId: null, sessionId: null, name: 'Empty session',
    startedAt: new Date().toISOString(), endedAt: new Date().toISOString(),
    sets: [{ exerciseId: 'db_curl', setIndex: 0, type: 'work', weightKg: 20, reps: 10, done: true }],
  }];
  const ui = mount(A.SessionPlayer, {
    db, update(fn) { fn(db); }, showToast() {}, freeform: true, onExit() {},
  });
  try {
    assert.ok(!ui.has('Dumbbell curl'), 'the finished one is not reopened: ' + ui.text.slice(0, 300));
  } finally { ui.unmount(); }
});

// ---- 5. the session runner's own instruments ----------------------------------------------------

test('the picture draws one column per movement, and marks the one you are on', () => {
  // It used to group its cells by movement AND paint the whole current movement gold, so a session
  // with nothing logged opened with two gold cells above the words "0 / 16 sets": the bar reading
  // started and the count reading not started, on the same line.
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const planned = (session.exercises || []).slice().sort((a, b) => a.order - b.order);
  // Everything up to a movement finished, and one set into that one - so the bar has a full cell, a
  // part-filled cell and an untouched one in it, which is the whole picture it is meant to draw.
  const partIdx = planned.findIndex((e, i) => i > 0 && (e.target.sets || 2) > 1);
  assert.ok(partIdx > 0, 'the fixture needs a multi-set movement to be part-way through');
  const sets = [];
  planned.forEach((e, mi) => {
    for (let si = 0; si < (e.target.sets || 2); si++) {
      const done = mi < partIdx || (mi === partIdx && si === 0);
      sets.push({ exerciseId: e.exerciseId, itemId: e.id, setIndex: si, type: 'work',
        weightKg: done ? 60 : 0, reps: done ? 8 : null, done: done });
    }
  });
  db.training.logs = [Object.assign(logFor(session, { blockId: block.id }), { sets: sets })];
  const ui = mount(A.SessionPlayer, {
    db, update() {}, showToast() {}, sessionId: session.id, blockId: block.id, onExit() {},
  });
  try {
    // Design 51 draws it as numbered tabs, each filling as its sets go in.
    const cols = S.lifts(ui), said = (c) => (/(\d+) of (\d+) sets? done/.exec(S.aria(c)) || []).slice(1).map(Number);
    assert.equal(cols.length, planned.length, 'one column per movement of the session');
    assert.deepEqual(cols.map(c => said(c)[1]), planned.map(e => e.target.sets || 2), 'counting its own sets');
    assert.equal(said(cols[0])[0], said(cols[0])[1], 'a finished movement is full');
    assert.equal(cols[0].querySelector('i > i').style.width, '100%');
    assert.equal(said(cols[partIdx])[0], 1, 'the one you are in shows how far');
    assert.deepEqual(cols.filter(c => c.getAttribute('aria-selected') === 'true'), [cols[partIdx]], 'and is the only one marked');
    assert.equal(said(cols[cols.length - 1])[0], 0, 'and one you have not reached is empty');
    // The count in the header counts the same blocks.
    assert.ok(S.btns(ui).some(b => S.aria(b).indexOf(sets.filter(x => x.done).length + ' of ' + sets.length + ' sets done') > 0), ui.text.slice(0, 120));
  } finally { ui.unmount(); }
});

test('the set count is not said twice on the same screen', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const ui = mount(A.SessionPlayer, {
    db, update() {}, showToast() {}, sessionId: session.id, blockId: block.id, onExit() {},
  });
  try {
    assert.ok(!/sets logged so far/.test(ui.text),
      'the spine says it, permanently and in view, so the foot of the page does not repeat it');
  } finally { ui.unmount(); }
});

test('a movement you have never trained does not offer a dead History option', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const ui = mount(A.SessionPlayer, {
    db, update() {}, showToast() {}, sessionId: session.id, blockId: block.id, onExit() {},
  });
  try {
    S.about(ui);
    assert.ok(ui.findEl('More for this lift'), 'the sheet is open');
    assert.ok(!ui.findEl('Every time you have done it'), 'nothing to show, so no way into history');
  } finally { ui.unmount(); }
});

test('every set ticked puts finishing in front of you', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const sets = [];
  (session.exercises || []).forEach(e => {
    for (let si = 0; si < (e.target.sets || 2); si++) {
      sets.push({ exerciseId: e.exerciseId, itemId: e.id, setIndex: si, type: 'work', weightKg: 60, reps: 8, done: true });
    }
  });
  db.training.logs = [Object.assign(logFor(session, { blockId: block.id }), { sets: sets })];
  const ui = mount(A.SessionPlayer, {
    db, update() {}, showToast() {}, sessionId: session.id, blockId: block.id, onExit() {},
  });
  try {
    assert.ok(S.gold(ui).textContent === 'Finish', 'the one thing left to do is on screen: ' + ui.text.slice(-200));
    assert.ok(/All \d+ sets done|That set is done/.test(ui.text),
      'and a finished movement does not claim to have a set outstanding');
  } finally { ui.unmount(); }
});

/* The runner announces focus mode, and takes it back on the way out.
 *
 * `App` hangs two things off this one flag: the tab bar steps aside for a session, and so does the
 * brand header (`{!focusMode && <MobileHeader/>}`). Both of those are the session getting the screen
 * to itself for an hour. Neither is testable from here - App needs a session and a store - but the
 * signal they both read is, and a signal that stopped firing, or stopped clearing, would leave
 * somebody stranded on a screen with no navigation at all.
 */
test('a running session asks for the screen, and gives it back', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const seen = [];
  const ui = mount(A.SessionPlayer, {
    db, update(fn) { fn(db); }, showToast() {},
    sessionId: session.id, blockId: block.id, onExit() {}, onFocusMode(on) { seen.push(on); },
  });
  assert.deepEqual(seen, [true], 'the session takes the screen as it opens: ' + JSON.stringify(seen));
  ui.unmount();
  assert.deepEqual(seen, [true, false], 'and hands the chrome back when it closes: ' + JSON.stringify(seen));
});

// The way out says where it goes. It was a bare arrow, and people looked for an exit and did not find one.
test('a running session has a named way back to Train', () => {
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  let out = 0;
  const ui = mount(A.SessionPlayer, {
    db, update(fn) { fn(db); }, showToast() {},
    sessionId: session.id, blockId: block.id, onExit() { out++; },
  });
  try {
    const back = ui.host.querySelector('.lb-top button');
    assert.equal(back.textContent.trim(), 'Train');
    ui.clickEl(back);
    assert.equal(out, 1, 'and one tap leaves');
  } finally { ui.unmount(); }
});

// ---- the session runner, after the "tick-first" pass -------------------------------------------

// A session part-way through, plus a WEEK OF HISTORY behind it, which is what makes "last time" a
// real number rather than a null. `done` sets are what the movement did today.
function partWayAccount(opts) {
  const o = opts || {};
  const block = minmax();
  const db = accountWith(block);
  const session = T.weekSessions(block, 1)[0];
  const planned = (session.exercises || []).slice().sort((a, b) => a.order - b.order);
  const today = A.Store.todayISO();
  // Last week: every movement done at 60kg for 8, so every row has something to carry forward.
  const before = {
    id: 'log_prev', dateISO: shift(today, -7), blockId: block.id, sessionId: session.id,
    name: session.name, startedAt: shift(today, -7) + 'T09:00:00.000Z', endedAt: shift(today, -7) + 'T10:00:00.000Z',
    sets: planned.reduce((a, e) => a.concat(Array.from({ length: e.target.sets || 2 }, (_, si) => ({
      exerciseId: e.exerciseId, itemId: e.id, setIndex: si, type: 'work',
      weightKg: 60, reps: 8, rir: 1, done: true,
    }))), []),
  };
  // Today: the movements named in `done` are finished, everything else is untouched and EMPTY -
  // which is what the effort-not-load rule leaves in the weight box.
  const doneIdx = o.done || [];
  const now = {
    id: 'log_live', dateISO: today, blockId: block.id, sessionId: session.id, name: session.name,
    startedAt: today + 'T09:00:00.000Z', endedAt: null,
    sets: planned.reduce((a, e, mi) => a.concat(Array.from({ length: e.target.sets || 2 }, (_, si) => ({
      exerciseId: e.exerciseId, itemId: e.id, setIndex: si, type: 'work',
      weightKg: doneIdx.indexOf(mi) >= 0 ? 62.5 : 0,
      reps: doneIdx.indexOf(mi) >= 0 ? 8 : null,
      rir: doneIdx.indexOf(mi) >= 0 ? 1 : null,
      done: doneIdx.indexOf(mi) >= 0,
    }))), []),
  };
  db.training.logs = o.noHistory ? [now] : [before, now];
  return { db, block, session, planned };
}

function runner(fx, onWrite) {
  let live = fx.db;
  return mount(A.SessionPlayer, {
    db: live, showToast() {}, onExit() {}, onFinish() {}, onFocusMode() {},
    sessionId: fx.session.id, blockId: fx.block.id,
    update(fn) { fn(live); onWrite && onWrite(live); },
  });
}

test('resuming a session brings "last time" back with it', () => {
  // `lastTime` is worked out from your history when a session is first laid out, and it was not
  // rebuilt on the way back in - so every weight to beat vanished the moment a phone locked itself
  // between sets, which is the NORMAL way to be in a session.
  const fx = partWayAccount();
  const ui = runner(fx);
  try {
    S.ready(ui);
    assert.equal(S.weight(ui), '60', 'last week\'s 60kg is on the line of a resumed session');
    assert.ok(S.slots(ui).every(b => /60 × 8/.test(b.textContent)), S.slots(ui).map(b => b.textContent).join(' | '));
  } finally { ui.unmount(); }
});

test('one tap logs last time\'s weight, and never invents an RIR', () => {
  // The weight is already there, so a set at the same load is a single tap. Effort is never filled
  // in - it is the one number only the lifter has.
  const fx = partWayAccount();
  let wrote = null;
  const ui = runner(fx, (d) => { wrote = d; });
  try {
    S.log(ui, 8);
    const log = wrote.training.logs.filter(l => l.id === 'log_live')[0];
    const first = log.sets.filter(s => s.done)[0];
    assert.equal(first.weightKg, 60, 'the weight came forward from last time');
    assert.equal(first.reps, 8, 'and the reps are the ones tapped');
    assert.equal(first.rir, null, 'but the effort is left blank rather than assumed');
  } finally { ui.unmount(); }
});

test('with no history behind it, the weight is asked for rather than guessed', () => {
  // There is nothing honest to carry forward on a movement you have never done, and inventing one
  // is the thing this whole rule exists to stop.
  const fx = partWayAccount({ noHistory: true });
  let wrote = null;
  const ui = runner(fx, (d) => { wrote = d; });
  try {
    assert.ok(/^Set the weight/.test(S.gold(ui).textContent), 'no weight, no logging by accident');
    S.log(ui, 8);                                                 // through "No weight used"
    const log = wrote.training.logs.filter(l => l.id === 'log_live')[0];
    assert.equal(log.sets.filter(s => s.done)[0].weightKg, 0, 'and it can still be said to have none');
  } finally { ui.unmount(); }
});

test('the warm-up is a step of its own, and goes once you are under the bar', () => {
  const fx = partWayAccount();
  const ui = runner(fx);
  try {
    if (S.btns(ui).some(b => S.aria(b) === 'No particular one')) S.press(ui, 'No particular one');
    assert.match(S.slots(ui)[0].textContent, /Warm-up\d[\d.]*×\d/, 'as weights, not a feature to find: ' + ui.text.slice(0, 400));
    S.log(ui, 8);
    assert.doesNotMatch(ui.text, /Warm-up/, 'and gone after the first set');
  } finally { ui.unmount(); }
});

test('finishing a movement moves you to the next one with work left, not the next one along', () => {
  // Sessions get done out of order - a rack is busy, so the accessory goes first - and advancing
  // blindly to the next number landed you on a card of ticks you had already filled.
  const ui = runner(partWayAccount());
  try {
    S.ready(ui);
    const total = S.lifts(ui).length, finish = () => { const at = S.liftName(ui); for (let i = 0; i < 8 && S.liftName(ui) === at; i++) { if (S.gold(ui)) S.go(ui); else S.press(ui, '1 or 2'); } };
    const names = S.lifts(ui).map(b => S.aria(b).split(', lift ')[0]);
    S.goLift(ui, names[1]); S.ready(ui); finish();                          // the second lift first
    S.goLift(ui, names[0]); S.ready(ui); finish();                          // then the first
    assert.equal(S.liftName(ui), names[2], 'the second is done, so it is skipped');
    S.goLift(ui, names[total - 1]); S.ready(ui); finish();                  // the last thing early
    assert.equal(S.liftName(ui), names[2], 'everything left is above you, so it wraps');
  } finally { ui.unmount(); }
});

test('the receipt writes straight sets the way a lifter writes them', () => {
  const kg = (n) => n + 'kg';
  // The normal case is the one that was longest: four sets at one weight said the weight four times.
  assert.equal(
    A.setsSummary([{ weightKg: 62.5, reps: 10 }, { weightKg: 62.5, reps: 10 }, { weightKg: 62.5, reps: 9 }, { weightKg: 62.5, reps: 9 }], kg),
    '62.5kg × 10, 10, 9, 9');
  // A change of weight is the news, so it starts a new run rather than being folded away.
  assert.equal(
    A.setsSummary([{ weightKg: 60, reps: 8 }, { weightKg: 60, reps: 8 }, { weightKg: 45, reps: 12 }], kg),
    '60kg × 8, 8 · 45kg × 12');
  // Back UP to a weight already used is still a new run: the order is what happened.
  assert.equal(
    A.setsSummary([{ weightKg: 60, reps: 8 }, { weightKg: 45, reps: 12 }, { weightKg: 60, reps: 6 }], kg),
    '60kg × 8 · 45kg × 12 · 60kg × 6');
  // Bodyweight has no number to say, and a set ticked without reps must not read as zero reps.
  assert.equal(A.setsSummary([{ weightKg: 0, reps: 12 }, { weightKg: 0, reps: 10 }], kg), 'BW × 12, 10');
  assert.equal(A.setsSummary([{ weightKg: 0, reps: null }], kg), 'BW × –');
  assert.equal(A.setsSummary([], kg), '');
});

test('there is a way to finish whether or not every set is ticked', () => {
  // It used to appear only once everything was ticked, so the ordinary end of a session - the gym is
  // closing and two movements are still open - reached the bottom of the screen and found no way to
  // say it was over.
  const part = partWayAccount({ done: [0] });
  const ui = runner(part);
  try {
    assert.ok(!/^Finish/.test(S.gold(ui).textContent), 'the committing version is held back while work is open');
    S.all(ui);
    assert.ok(ui.has('Finish now') && /\d+ sets? saved/.test(ui.text), 'with the count, and no question: ' + ui.text.slice(-220));
  } finally { ui.unmount(); }

  // Everything ticked is a different KIND of object: the thing you came to do, so it takes the gold.
  const all = partWayAccount({ done: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
  const ui2 = runner(all);
  try {
    assert.ok(S.gold(ui2).textContent === 'Finish', 'every set in gets the committing button: ' + ui2.text.slice(-220));
  } finally { ui2.unmount(); }
});

// ---- choosing which days you train -------------------------------------------------------------

const FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const fourDay = () => T.generateBlock({
  daysPerWeek: 4, weeks: 4, shape: 'build4',
  targets: T.defaultTargets({ experience: 'intermediate' }), name: 'X', startISO: '2026-08-17',
});
const byLabel = (ui, start) => Array.from(ui.host.querySelectorAll('button')).filter(b => (b.getAttribute('aria-label') || '').indexOf(start) === 0)[0];

test('moving a session onto a rest day moves it in every week of the block', () => {
  const block = fourDay();
  const live = accountWith(block);
  const ui = mount(A.ScheduleDays, {
    db: live, showToast() {}, isPremium: true, onUpgrade() {}, block, onBack() {},
    update(fn) { fn(live); },
  });
  try {
    assert.ok(ui.has('Upper A'), 'every session of the week is listed: ' + ui.text.slice(0, 200));
    assert.ok(ui.has('Nothing to change'), 'and it opens with nothing to save');
    const rows = T.scheduleOf(block, A.Store.todayISO());
    const rest = [0, 1, 2, 3, 4, 5, 6].filter(d => rows.every(r => r.dayOfWeek !== d))[0];
    const first = rows[0];
    // Tap the session, then tap the day: the same move as a drag, without one.
    ui.clickEl(byLabel(ui, 'Move ' + first.name.split(' - ')[0] + ', on '));
    assert.ok(ui.has('Tap the day it goes on'), 'it says what to do next');
    ui.clickEl(byLabel(ui, 'Move ' + first.name.split(' - ')[0] + ' to ' + FULL[rest]));
    ui.click('Save these days');
    for (let w = 1; w <= 4; w++) {
      const wk = live.training.blocks[0].sessions.filter(s => s.week === w);
      const days = wk.map(s => s.dayOfWeek);
      assert.ok(days.indexOf(rest) !== -1, 'week ' + w + ' trains ' + FULL[rest]);
      assert.ok(days.indexOf(first.dayOfWeek) === -1, 'and not the day it left');
    }
  } finally { ui.unmount(); }
});

test('moving a session onto another session swaps them', () => {
  const block = fourDay();
  const live = accountWith(block);
  const ui = mount(A.ScheduleDays, {
    db: live, showToast() {}, isPremium: true, onUpgrade() {}, block, onBack() {},
    update(fn) { fn(live); },
  });
  try {
    const rows = T.scheduleOf(block, A.Store.todayISO());
    const a = rows[0], b = rows[1];
    ui.clickEl(byLabel(ui, 'Move ' + b.name.split(' - ')[0] + ', on '));
    ui.clickEl(byLabel(ui, 'Swap ' + b.name.split(' - ')[0] + ' with ' + a.name.split(' - ')[0] + ' on ' + FULL[a.dayOfWeek]));
    ui.click('Save these days');
    const wk = live.training.blocks[0].sessions.filter(s => s.week === 1);
    const at = (id) => wk.filter(s => s.id === id)[0].dayOfWeek;
    assert.equal(at(b.id), a.dayOfWeek, 'the moved session took the day');
    assert.equal(at(a.id), b.dayOfWeek, 'and the one it landed on took its old day');
  } finally { ui.unmount(); }
});

test('tapping a picked-up session again puts it back down', () => {
  const block = fourDay();
  const ui = mount(A.ScheduleDays, {
    db: accountWith(block), showToast() {}, isPremium: true, onUpgrade() {}, block, onBack() {}, update() {},
  });
  try {
    const name = T.scheduleOf(block, A.Store.todayISO())[0].name.split(' - ')[0];
    const grip = () => byLabel(ui, 'Move ' + name + ', on ');
    ui.clickEl(grip());
    assert.ok(ui.has('Tap the day it goes on'));
    ui.clickEl(grip());
    assert.ok(!ui.has('Tap the day it goes on'), 'the second tap cancels');
  } finally { ui.unmount(); }
});

test('the grip moves a session a day at a time from the keyboard', () => {
  const block = fourDay();
  const ui = mount(A.ScheduleDays, {
    db: accountWith(block), showToast() {}, isPremium: true, onUpgrade() {}, block, onBack() {}, update() {},
  });
  try {
    const rows = T.scheduleOf(block, A.Store.todayISO());
    const last = rows[rows.length - 1];
    const grip = byLabel(ui, 'Move ' + last.name.split(' - ')[0] + ', on ');
    React.act(() => { grip.dispatchEvent(new grip.ownerDocument.defaultView.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    assert.ok(byLabel(ui, 'Move ' + last.name.split(' - ')[0] + ', on ' + FULL[last.dayOfWeek + 1]), 'it is a day later');
    assert.ok(ui.has('Save these days'));
  } finally { ui.unmount(); }
});

test('a brand new block asks which days before it hands you the plan', () => {
  // The default week is a good guess and still only a guess about somebody's Tuesdays. The moment it
  // is cheapest to correct is before the first session has been run against it.
  const block = T.generateBlock({
    daysPerWeek: 4, weeks: 4, shape: 'build4',
    targets: T.defaultTargets({ experience: 'intermediate' }), name: 'X', startISO: '2026-08-17',
  });
  const db = accountWith(block);
  const ui = mount(A.ScheduleDays, {
    db, showToast() {}, isPremium: true, onUpgrade() {}, block, fresh: true, onBack() {}, update() {},
  });
  try {
    assert.ok(ui.has('Which days?'),
      'it is framed as the last question of building one: ' + ui.text.slice(0, 200));
    // Confirming the default is a real answer, and the commonest one, so the way out is never dead.
    assert.ok(ui.has('Start X'), 'and confirming the default is always pressable: ' + ui.text.slice(-200));
  } finally { ui.unmount(); }
});
