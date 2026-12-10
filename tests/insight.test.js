'use strict';
// Tests for app/insight.js: the patterns the buddy finds across a fortnight, and the guard on what
// the model is allowed to send back. Plus the two places this has to stay in step with other files:
// the proxy's feature signature, and the dialogue menu's own class.
const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const Insight = require('../app/insight.js');

const ROOT = path.join(__dirname, '..');
const APP = readFileSync(path.join(ROOT, 'app', 'src', 'app.jsx'), 'utf8');
const PROXY = readFileSync(path.join(ROOT, 'supabase', 'functions', 'ai-proxy', 'index.ts'), 'utf8');
const CSS = readFileSync(path.join(ROOT, 'app', 'src', 'styles.css'), 'utf8');

// 14 days ending yesterday. 2026-11-23 is a Monday, so dow runs 0..6 twice.
function fortnight(fn) {
  const days = [];
  for (let i = 0; i < 14; i++) {
    const date = new Date(Date.UTC(2026, 10, 23 + i)).toISOString().slice(0, 10);
    const d = { date, dow: i % 7, logged: true, kcal: 2000, kcalTarget: 2000, protein: 150, proteinTarget: 150,
      fibre: 30, fibreTarget: 30, trained: false, sleepScore: null, steps: null,
      meals: [{ name: 'Breakfast', kcal: 500, protein: 40 }, { name: 'Lunch', kcal: 700, protein: 50 }, { name: 'Dinner', kcal: 800, protein: 60 }] };
    days.push(fn ? fn(d, i) || d : d);
  }
  return { days, weights: [], goal: { type: 'cut', weeklyKg: null } };
}
const keys = (input, opts) => Insight.findings(input, opts).map(f => f.key);

test('a clean fortnight says something good rather than inventing a problem', () => {
  const f = Insight.findings(fortnight());
  assert.ok(f.length > 0);
  assert.strictEqual(f[0].tone, 'good');
  assert.ok(f.every(x => x.tone === 'good'), 'nothing should be wrong: ' + f.map(x => x.key));
});

test('too little logged says nothing at all', () => {
  const input = fortnight((d, i) => (i < 10 ? Object.assign(d, { logged: false, kcal: 0, protein: 0, meals: [] }) : d));
  assert.deepStrictEqual(Insight.findings(input), []);
  assert.strictEqual(Insight.pick(input), null);
});

test('a half-logged day is not read as under-eating', () => {
  // A coffee at 9am is a logged day but not an eaten one, so it must not drag the averages.
  const input = fortnight((d, i) => (i === 3 ? Object.assign(d, { kcal: 60, protein: 2 }) : d));
  const g = Insight.digest(input);
  assert.strictEqual(g.fullDays, 13);
  assert.strictEqual(g.avgKcal, 2000);
});

test('weekends running over the week are found, with the gap in the sentence', () => {
  const input = fortnight(d => (d.dow >= 5 ? Object.assign(d, { kcal: 2600 }) : d));
  const top = Insight.pick(input);
  assert.strictEqual(top.key, 'weekend_drift');
  assert.match(top.text, /600 kcal a day/);
  assert.match(top.text, /1,200 kcal a week/);
  assert.strictEqual(top.facts.gapPerDay, 600);
});

test('a protein gap names the meal where it goes missing', () => {
  const input = fortnight(d => Object.assign(d, { protein: 110,
    meals: [{ name: 'Breakfast', kcal: 500, protein: 8 }, { name: 'Lunch', kcal: 700, protein: 45 }, { name: 'Dinner', kcal: 800, protein: 57 }] }));
  const f = Insight.findings(input).find(x => x.key === 'protein_gap');
  assert.ok(f, 'protein gap not found');
  assert.match(f.text, /0 of 14 days/);
  assert.match(f.text, /Breakfast is usually the light one, averaging 8g/);
  assert.strictEqual(f.action, 'cook');
});

test('a stalled trend on an on-target fortnight points at the check-in', () => {
  const input = fortnight();
  input.weights = [{ date: '2026-11-20', kg: 80 }, { date: '2026-11-25', kg: 80.1 }, { date: '2026-11-30', kg: 79.95 }, { date: '2026-12-05', kg: 80 }];
  const f = Insight.findings(input).find(x => x.key === 'pace_stall');
  assert.ok(f, keys(input).join(','));
  assert.strictEqual(f.action, 'checkin');
});

test('losing too fast is flagged, and a steady loss is praised', () => {
  const fast = fortnight();
  fast.weights = [{ date: '2026-11-22', kg: 82 }, { date: '2026-11-27', kg: 81 }, { date: '2026-12-01', kg: 80.2 }, { date: '2026-12-06', kg: 79.6 }];
  assert.ok(keys(fast).includes('pace_fast'));
  const steady = fortnight();
  steady.weights = [{ date: '2026-11-22', kg: 80 }, { date: '2026-11-27', kg: 79.8 }, { date: '2026-12-01', kg: 79.6 }, { date: '2026-12-06', kg: 79.4 }];
  assert.ok(keys(steady).includes('pace_good'));
});

test('training days eaten lower than rest days are caught', () => {
  const input = fortnight(d => (d.dow % 2 === 0 ? Object.assign(d, { trained: true, kcal: 1700 }) : d));
  assert.ok(keys(input).includes('training_fuel'));
});

test('a weekday that keeps going unlogged is named', () => {
  const input = fortnight(d => (d.dow === 4 ? Object.assign(d, { logged: false, kcal: 0, protein: 0, meals: [] }) : d));
  const f = Insight.findings(input).find(x => x.key === 'blind_spot');
  assert.ok(f);
  assert.match(f.text, /^Fridays/);
});

test('a finding shown recently gives way to a different one', () => {
  const input = fortnight(d => Object.assign(d, d.dow >= 5 ? { kcal: 2600 } : {}, { fibre: 10 }));
  assert.strictEqual(Insight.pick(input).key, 'weekend_drift');
  const next = Insight.pick(input, { today: '2026-12-07', recent: { weekend_drift: '2026-12-06' } });
  assert.notStrictEqual(next.key, 'weekend_drift');
  // ...but only for a few days: a true thing is still true next week.
  assert.strictEqual(Insight.pick(input, { today: '2026-12-14', recent: { weekend_drift: '2026-12-06' } }).key, 'weekend_drift');
});

test('every finding is a short plain sentence pointing somewhere the app goes', () => {
  const inputs = [
    fortnight(d => (d.dow >= 5 ? Object.assign(d, { kcal: 2600 }) : d)),
    fortnight(d => Object.assign(d, { protein: 100, fibre: 8 })),
    fortnight(d => (d.dow % 2 === 0 ? Object.assign(d, { trained: true, kcal: 1700, protein: 120 }) : d)),
  ];
  for (const input of inputs) {
    for (const f of Insight.findings(input)) {
      assert.ok(f.text.length <= 260, 'too long for the dialogue: ' + f.text);
      assert.ok(!f.text.includes('—'), 'em dash: ' + f.text);
      assert.ok(f.action == null || ['log', 'cook', 'progress', 'train', 'checkin'].includes(f.action), f.action);
    }
  }
});

test('the model reply is validated, not trusted', () => {
  assert.deepStrictEqual(Insight.parseAI('{"key":"weekend_drift","text":"Your weekends run 600 kcal over. Plan Saturday lunch on Friday night.","action":"progress"}'),
    { key: 'weekend_drift', text: 'Your weekends run 600 kcal over. Plan Saturday lunch on Friday night.', action: 'progress' });
  // Fenced, with an unknown action: the text survives, the action does not.
  const fenced = Insight.parseAI('```json\n{"key":"x","text":"Breakfast is where your protein goes missing, about 8g.","action":"delete_everything"}\n```');
  assert.strictEqual(fenced.action, null);
  assert.ok(fenced.text.startsWith('Breakfast'));
  assert.strictEqual(Insight.parseAI('{"text":"none"}'), null, 'too short');
  assert.strictEqual(Insight.parseAI('{"text":"' + 'a'.repeat(400) + '"}'), null, 'too long');
  assert.strictEqual(Insight.parseAI('{"text":"**Bold** claims are markdown, which the dialogue cannot show."}'), null);
  assert.strictEqual(Insight.parseAI('not json'), null);
  assert.ok(!Insight.parseAI('{"text":"Weekends are heavy — plan Saturday in advance this week."}').text.includes('—'));
});

test('the proxy classifies the read as its own Premium feature, ahead of the coach signature', () => {
  const sig = 'You are Macrosaurus, reading a fortnight';
  assert.ok(APP.includes("'" + sig), 'the app prompt lost its signature');
  assert.ok(PROXY.includes("p.includes('" + sig + "')) return 'insight'"));
  assert.ok(PROXY.indexOf(sig) < PROXY.indexOf("p.includes('You are Macrosaurus')) return 'coach'"), 'insight must be matched before coach');
  assert.match(PROXY, /feature === 'insight'[\s\S]{0,80}premium_required/);
});

test('the background read never opens a paywall by itself', () => {
  assert.match(APP, /buddyInsightAI[\s\S]*?silent: true/);
  assert.match(APP, /!opts\.silent && \(e\.type === 'free_limit'/);
});

test('the dialogue menu has its own class, so the start menu frame cannot leak into it', () => {
  assert.match(APP, /role="menu" className=\{'ms-dmenu '/);
  assert.match(CSS, /\.ms-dmenu \{/);
  // .ms-menu is the start menu's framed window now; a second rule for it would be the old collision.
  assert.strictEqual((CSS.match(/^\.ms-menu \{/gm) || []).length, 1);
});

// Coming off a cut: the buddy says the scale will rise and why, before it scares anyone back into a
// diet, and stops once the fortnight the check-ins treat as water is over.
test('a step up in calories off a cut: the buddy explains the water rise first, for a fortnight', () => {
  const input = Object.assign(fortnight(), { goal: { type: 'maintain', weeklyKg: null }, today: '2026-12-07',
    goalChange: { date: '2026-12-06', fromKcal: 1971, toKcal: 2758, fromGoal: 'cut' } });
  const f = Insight.findings(input);
  assert.strictEqual(f[0].key, 'refill');
  assert.ok(/came off your cut/.test(f[0].text) && /787 kcal/.test(f[0].text) && /not fat/.test(f[0].text), f[0].text);
  assert.ok(!keys(Object.assign({}, input, { today: '2026-12-21' })).includes('refill'), 'over after a fortnight');
  assert.ok(!keys(Object.assign({}, input, { goalChange: Object.assign({}, input.goalChange, { toKcal: 2100 }) })).includes('refill'), 'a small step is not a refill');
  assert.ok(!keys(Object.assign({}, input, { goalChange: Object.assign({}, input.goalChange, { toKcal: 1700 }) })).includes('refill'), 'a step down is not a refill');
});

test('the refill input reads the latest goal change and the goal it came from', () => {
  assert.ok(/function recentGoalChange\(db, today\)/.test(APP));
  assert.ok(/goalChange: recentGoalChange\(db, today\)/.test(APP));
});
