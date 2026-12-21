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
