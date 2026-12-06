'use strict';
// The buddy's lines on Today are read on every open, so they are the copy most likely to be skimmed.
// These hold the rules from the messaging pass in place: no marketing in the buddy's mouth, short
// lines, and a protein nudge that says what would close the gap rather than repeating the number the
// macro card already shows.
const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const Insight = require('../app/insight.js');
const { app } = require('./helpers/app.js');

const SRC = readFileSync(path.join(__dirname, '..', 'app', 'src', 'app.jsx'), 'utf8');
const body = (name) => { const a = SRC.indexOf('function ' + name + '('); return SRC.slice(a, SRC.indexOf('\n}\n', a)); };

test('the buddy carries no adverts', () => {
  const eng = body('engagementNudge');
  for (const ad of ['nudge_ig', 'nudge_feedback', 'nudge_amber', 'nudge_shop', 'nudge_cook', 'nudge_fridge', 'nudge_fight', 'instagram']) {
    assert.ok(!eng.includes("'" + ad + "'"), ad + ' is back in the buddy ladder');
  }
});

test('resting lines are one short sentence', () => {
  const a = SRC.indexOf('const REST_LINES = {');
  const block = SRC.slice(a, SRC.indexOf('\n};\n', a));
  const lines = [...block.matchAll(/^\s+'([^']+)',$/gm)].map(m => m[1]);
  assert.ok(lines.length >= 10, 'found ' + lines.length);
  for (const l of lines) assert.ok(l.length <= 70, 'too long: ' + l);
});

test('the ladder lines drop the warm-up', () => {
  for (const filler of ['Morning! I’m getting hungry', 'Psst', 'Did you know', 'actually grows me', 'Want the full read', 'Nothing in the bowl']) {
    assert.ok(!SRC.includes(filler), 'filler is back: ' + filler);
  }
});

test('the protein fix picks a lean food they eat, sized to the gap', () => {
  const log = [
    { date: '2026-11-20', name: 'Chicken salad wrap', kcal: 420, protein: 31 },
    { date: '2026-11-24', name: 'Chicken salad wrap', kcal: 410, protein: 30 },
    { date: '2026-11-21', name: 'Greek yoghurt 0%', kcal: 120, protein: 20 },
    { date: '2026-11-25', name: 'Greek yoghurt 0%', kcal: 120, protein: 20 },
    { date: '2026-11-22', name: 'Steak dinner', kcal: 900, protein: 60 },      // once only
    { date: '2026-11-22', name: 'Cheese toastie', kcal: 520, protein: 22 },    // too fatty
    { date: '2026-11-26', name: 'Cheese toastie', kcal: 520, protein: 22 },
  ];
  assert.deepStrictEqual(Insight.proteinFix(log, 32, 900), { name: 'Chicken salad wrap', protein: 31, kcal: 420 });
  // A small gap gets the small food, not the big one.
  assert.strictEqual(Insight.proteinFix(log, 18, 900).name, 'Greek yoghurt 0%');
  // Not enough calories left for the wrap: the yoghurt instead.
  assert.strictEqual(Insight.proteinFix(log, 32, 200).name, 'Greek yoghurt 0%');
  assert.strictEqual(Insight.proteinFix(log, 6, 900), null, 'too small a gap to bother');
  assert.strictEqual(Insight.proteinFix([], 40, 900), null);
});

test('on the demo account the protein line names something from their own log', () => {
  const A = app();
  const db = A.demoState();
  const today = A.Store.todayISO();
  const fix = A.Insight.proteinFix(A.recentFoodLog(db, today), 30, 1000);
  assert.ok(fix, 'the demo log should have a lean habit to suggest');
  assert.ok(A.recentFoodLog(db, today).every(e => e.date < today), 'today must not suggest itself');
});
