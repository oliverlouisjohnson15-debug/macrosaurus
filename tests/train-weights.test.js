'use strict';
/* Weights do not always go up in 2.5 kg. These pin what a machine's own step does to what is shown,
 * saved, offered next and asked for. */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../app/training.js');
const cable = T.byId('cable_curl'), db = T.byId('db_lateral'), bench = T.byId('bb_bench');
const kg = (step, more) => Object.assign({ unit: 'kg', step, explicit: true }, more);
const range = { repLow: 8, repHigh: 12, sets: 3, rir: 2 };

test('what a machine shows is what comes back, for every step', () => {
  for (const spec of [kg(1), kg(1.25), kg(2), kg(2.5), kg(5), kg(1.5), kg(1.25, { perSide: true }), { unit: 'pin', step: 1, explicit: true }]) {
    for (let v = spec.step; v < 120; v += spec.step) assert.equal(T.toMachine(T.fromMachine(v, spec), spec), Math.round(v * 100) / 100, JSON.stringify(spec) + ' ' + v);
  }
  for (const side of [false, true]) for (let v = 2.5; v < 300; v += 2.5) {
    const lb = { unit: 'lb', step: 2.5, perSide: side, explicit: true };
    assert.equal(T.toMachine(T.fromMachine(v, lb), lb), v, v + ' lb');
  }
  assert.equal(T.toMachine(11.25, kg(1.25)), 11.25, '11.25 used to read 11.3, and was then saved as 11.3');
});

test('the next weight is a notch, or a nearer one this machine has already shown', () => {
  assert.equal(T.nextWeight(22.5, 1, cable, kg(1.25)), 23.75);
  assert.equal(T.nextWeight(20, 1, cable, kg(1.25, { perSide: true })), 22.5, 'a plate each side moves two');
  assert.equal(T.nextWeight(7, 1, cable, kg(10), [7, 12, 17]), 12, 'a 7, 12, 17 stack is climbed as it is built');
  assert.equal(T.nextWeight(17, -1, cable, kg(10), [7, 12, 17]), 12);
  assert.equal(T.nextWeight(5, -1, cable, kg(5)), 5, 'never down to nothing');
  assert.equal(T.nextWeight(4, 1, cable, { unit: 'pin', step: 1, explicit: true }), 5);
});

test('a big jump asks for more reps before you take it', () => {
  assert.equal(T.repsNeeded(60, 62.5, range), 12, 'a small one is the top of the range');
  assert.ok(T.repsNeeded(15, 20, range) > 12);
  assert.ok(T.repsNeeded(5, 10, range) <= 20, 'and never more than eight over');
  assert.equal(T.repsNeeded(4, 5, range, { unit: 'pin' }), 12, 'a pin is not a weight');
});

test('next time only goes up when the first set has earned the jump', () => {
  const did = (...reps) => reps.map(r => ({ done: true, type: 'work', weightKg: 15, reps: r }));
  const five = { spec: kg(5) };
  assert.equal(T.progressExercise(range, did(12, 12, 12), cable, five).action, 'reps');
  const at = T.goUpAt(15, range, cable, five);
  const up = T.progressExercise(range, did(at.reps, 12, 12), cable, five);
  assert.equal(up.action, 'load');
  assert.equal(up.weightKg, at.kg, 'the sheet and the plan promise the same weight');
  assert.equal(T.progressExercise(range, did(12, 12, 12), cable, {}).action, 'load', 'with no machine told, it is as it was');
});

test('the next set moves only when the last one was outside the range', () => {
  assert.deepEqual(T.nextSetWeight(20, 10, range, cable, kg(2.5)), { kg: 20, why: null });
  const down = T.nextSetWeight(30, 5, range, cable, kg(2.5));
  assert.equal(down.why, 'down'); assert.ok(down.kg < 30 && down.kg >= 22.5);
  assert.equal(T.nextSetWeight(20, 18, range, cable, kg(2.5)).kg, 22.5);
  assert.equal(T.nextSetWeight(0, 5, range, cable, kg(2.5)).why, null, 'bodyweight has nowhere to go');
});

test('warm-ups land on weights the machine has', () => {
  T.warmupSets(50, bench, { spec: kg(4) }).forEach(u => assert.equal(u.weightKg % 4, 0));
  T.warmupSets(24, db, {}).forEach(u => assert.equal(u.weightKg % 2, 0));
});
