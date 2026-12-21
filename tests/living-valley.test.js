// Design 48 (notes 07 and 08): the living valley, growth by total active days, and free AI reads.
const test = require('node:test');
const assert = require('node:assert');
const Game = require('../app/game.js');

test('water follows the last seven days: dry, trickle, pool, stream, river', () => {
  const w = n => Game.valleyState({ daysLast7: n, daysTotal: 40 }).water;
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map(w), [-1, 0, 1, 1, 2, 2, 3, 3]);
  assert.strictEqual(Game.valleyState({ daysLast7: 0 }).waterName, 'a dry spring');
  assert.strictEqual(Game.valleyState({ daysLast7: 4 }).waterName, 'a stream');
});

test('the first log of day one starts the spring', () => {
  assert.strictEqual(Game.valleyState({ daysLast7: 0, daysTotal: 0 }).water, -1);
  assert.strictEqual(Game.valleyState({ daysLast7: 1, daysTotal: 1 }).water, 0);
});

test('green is all time and never goes away in a quiet week', () => {
  const quiet = Game.valleyState({ daysLast7: 0, daysTotal: 95 });
  assert.strictEqual(quiet.green, 3);
  assert.strictEqual(quiet.water, -1);
  assert.deepStrictEqual([0, 6, 7, 29, 30, 89, 90].map(n => Game.greenLevel(n)), [0, 0, 1, 1, 2, 2, 3]);
});

test('life follows: dragonflies with running water, Vita at 30, pterosaurs at 90', () => {
  assert.strictEqual(Game.valleyState({ daysLast7: 1, daysTotal: 3 }).dragonflies, 0);
  assert.strictEqual(Game.valleyState({ daysLast7: 3, daysTotal: 3 }).dragonflies, 1);
  const v = Game.valleyState({ daysLast7: 5, daysTotal: 34 });
  assert.strictEqual(v.vita, true); assert.strictEqual(v.pteros, false);
  assert.strictEqual(Game.valleyState({ daysLast7: 5, daysTotal: 90 }).pteros, true);
});

test('a declared rest holds the water where it was', () => {
  const v = Game.valleyState({ daysLast7: 1, daysTotal: 40, resting: true, heldWeek: 5 });
  assert.strictEqual(v.water, 2);
});

test('growth follows total active days and never shrinks', () => {
  assert.deepStrictEqual([0, 1, 6, 7, 30, 90, 180].map(Game.growthIndex), [0, 1, 1, 2, 3, 4, 5]);
  const kept = Game.growthView(4, 12);   // reached Veloci on the old streak rules: kept
  assert.strictEqual(kept.stage, 4); assert.strictEqual(kept.asleep, false);
  const v = Game.growthView(2, 34);
  assert.strictEqual(v.stage, 3); assert.strictEqual(v.ratchet, true); assert.strictEqual(v.nextAt, 90);
});

test('field notes list what lives in the valley with the day it came, newest first', () => {
  const days = Array.from({ length: 34 }, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'));
  const { notes, next } = Game.valleyNotes(days);
  assert.deepStrictEqual(notes.map(n => n.k), ['vita', 'cycads', 'ferns', 'spring']);
  assert.strictEqual(notes[2].date, '2026-11-07');
  assert.strictEqual(next.day, 90);
});

test('three free AI reads a day, unlimited on Premium', () => {
  assert.strictEqual(Game.FREE_AI_DAILY, 3);
  assert.strictEqual(Game.aiReadsLeft(1, false), 2);
  assert.strictEqual(Game.aiReadsLeft(5, false), 0);
  assert.strictEqual(Game.aiReadsLeft(5, true), Infinity);
});

// ---- Local first, outfits by time, and the profile (design 48, notes 06 and 08) ----
const Talk = require('../app/talk.js');
const { app, render } = require('./helpers/app.js');
const CTX = {
  meals: [{ id: 'm_1', name: 'Breakfast' }, { id: 'm_2', name: 'Lunch' }],
  foods: [{ name: 'Chicken breast', saved_base: {} }, { name: 'Flat white', saved_kind: 'serving', saved_serving_g: 250 }],
  savedMeals: [{ name: 'Porridge bowl' }],
  words: [{ word: 'the big bowl', name: 'Porridge bowl', kind: 'meal' }],
};

test('the box matches your own foods before it spends an AI read', () => {
  assert.deepStrictEqual(Talk.localMatch('I had porridge bowl for breakfast', CTX), { kind: 'saved_meal', name: 'Porridge bowl', mealId: 'm_1' });
  assert.deepStrictEqual(Talk.localMatch('150 grams of chicken breast for lunch', CTX), { kind: 'known_food', name: 'Chicken breast', grams: 150, mealId: 'm_2' });
  assert.strictEqual(Talk.localMatch('had a flat white', CTX).grams, 250, 'a serving food uses its own serving');
  assert.strictEqual(Talk.localMatch('the big bowl for lunch', CTX).name, 'Porridge bowl', 'a word you taught it');
  // Strict on purpose: a wrong free guess is worse than a right paid one.
  assert.strictEqual(Talk.localMatch('chicken', CTX), null);
  assert.strictEqual(Talk.localMatch('chicken breast', CTX), null, 'no grams and no serving: ask the model');
  assert.strictEqual(Talk.localMatch('a sandwich and crisps', CTX), null);
});

test('outfits open with active days, and owned ones stay owned', () => {
  const at = (days, owned) => Game.outfitsFor(owned || [], days, false, '2026-12').filter(o => o.open).map(o => o.id);
  assert.deepStrictEqual(at(0), []);
  assert.deepStrictEqual(at(14), ['aura_ember', 'aura_frost']);
  assert.ok(at(0, ['aura_veil']).includes('aura_veil'), 'a bought outfit is never taken away');
  const prem = Game.outfitsFor([], 0, true, '2026-12').filter(o => o.premium);
  assert.ok(prem.length >= 1 && prem.every(o => o.open), 'Premium opens its monthly auras');
  assert.ok(!Game.outfitsFor([], 0, true, '2026-12').some(o => o.id === 'aura_rose'), 'a future month is not out yet');
});

test("Chompers' profile: growth by active days, field notes, no streak, amber or shop", () => {
  const A = app();
  const iso = d => A.shiftISO(A.Store.todayISO(), -d);
  const log_entries = Array.from({ length: 8 }, (_, i) => ({ date: iso(i), meal_id: 'm_1', computed_macros: { kcal: 400 } }));
  const db = { buddy: { name: 'Chompers', hatched: true, stage: 2, species: 'doux' }, log_entries, game_awards: { 'trophy:bond_hatch': iso(7), 'trophy:streak7': iso(1) }, amber_ledger: [{ delta: 500 }] };
  const r = render(A.ChompersProfile, { db, update() {}, isPremium: false, onOpenName() {}, onChat() {} });
  assert.ok(r.has('8 active days'));
  assert.ok(r.has('Saurling at 30'));
  assert.ok(r.has('never shrinks'));
  assert.ok(r.has('Field notes'));
  assert.ok(r.has('Ferns at the pool'), 'the day-7 note');
  assert.ok(r.has('It Hatched!'), 'a kept trophy');
  assert.ok(!r.has('Week Strong'), 'streak trophies retire');
  assert.ok(r.has('Words I know'));
  assert.ok(!/amber|Battle|Shop|Streak|Bond/i.test(r.text || r.html.replace(/<[^>]+>/g, ' ')), 'no fight, amber, shop, streak or bond');
});

test('the proxy counts free reads by the day, and falls back to the month before its migration', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'supabase', 'functions', 'ai-proxy', 'index.ts'), 'utf8');
  assert.ok(/from\('ai_daily'\)/.test(src));
  assert.ok(/const used = daily \? daily\.calls : calls/.test(src));
  assert.ok((src.match(/add_ai_daily/g) || []).length >= 2, 'counted on both the streamed and the plain path');
  const sql = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'supabase', 'migrations', '20261221120000_free_ai_daily.sql'), 'utf8');
  assert.ok(/free_ai_daily integer not null default 3/.test(sql));
});
