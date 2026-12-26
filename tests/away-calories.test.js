'use strict';
// A trip eaten at a number they named, big days that can sit on top, and evening out plus check-ins
// waiting until they are home (design-plans/54).
const { test } = require('node:test');
const assert = require('node:assert');
const E = require('../app/engine.js');
const { app, mount, render } = require('./helpers/app.js');
const A = app();

const maintain = { sex: 'male', goalType: 'maintain', rateKgPerWeek: 0.75 };
const trip = (o) => Object.assign({ id: 't', start: '2026-12-27', end: '2027-01-01', kind: 'travel', label: 'Away', hold: false,
  acceptRateKgPerWeek: null, data: 'sparse', dayKcal: 2200, highDays: ['2026-12-28', '2026-12-31'], deltaPct: 0.25 }, o);
const DAYS = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
function account(plans, o) {
  return Object.assign({
    profile: Object.assign({}, maintain, { age: 32, heightCm: 175, weightKg: 82, activityLevel: 'very', checkinDay: 5, weight_unit: 'kg',
      cycling: { flex: true, enabled: true, highDays: [5, 6], lowDays: [], deltaPct: 0.25 }, cyclingHistory: [],
      carryover: { enabled: true, mode: 'dispersed', capKcal: 600 } }),
    targets: [{ id: 'b', effective_date: '2026-12-11', kcal: 2758, protein_g: 170, carbs_g: 310, fat_g: 86 }],
    log_entries: [{ id: 'x', date: '2026-12-23', computed_macros: { kcal: 3800 } }],
    weight_entries: [], checkins: [{ date: '2026-12-23' }], last_checkin: '2026-12-23', day_overrides: {}, week_plans: plans,
  }, o);
}
const kcals = (db, days) => days.map(d => A.effectiveTarget(db, d).eff.kcal);

test('a named number moves a Maintain goal, which a pace never could', () => {
  assert.equal(E.planKcalDelta(trip(), maintain, 2758), -558);
  assert.equal(E.planRate(trip(), maintain), null, 'and there is no pace to quote');
});

test('a named number never goes under the floor', () => {
  assert.equal(2758 + E.planKcalDelta(trip({ dayKcal: 900 }), maintain, 2758), E.kcalFloor(maintain));
});

test('big days on top leave every other day alone', () => {
  const pl = trip({ highFree: true });
  assert.deepEqual(DAYS.map(d => 2758 + E.planDayDelta(pl, maintain, d, 2758, 1500, '2027-01-05')), [2200, 2750, 2200, 2200, 2750, 2200]);
  assert.equal(E.planDayDelta(pl, maintain, '2027-01-02', 2758, 1500, '2027-01-05'), 0, 'and none of it lands on a day at home');
});

test('big days the others cover still add up to the number named', () => {
  const total = DAYS.reduce((s, d) => s + 2758 + E.planDayDelta(trip(), maintain, d, 2758, 1500), 0);
  assert.equal(total, 2200 * 6);
});

test('away with evening out paused, every day is exactly its number', () => {
  assert.deepEqual(kcals(account([trip({ highFree: true, pause: true })]), DAYS), [2200, 2750, 2200, 2200, 2750, 2200]);
  const running = kcals(account([trip({ highFree: true })]), DAYS);
  assert.ok(running[0] < 2200, 'a window without the flag keeps paying back, as it did: ' + running[0]);
});

test('home again, evening out starts clean: nothing from before or during the trip is billed', () => {
  const db = account([trip({ highFree: true, pause: true })]);
  db.log_entries.push({ id: 'y', date: '2026-12-31', computed_macros: { kcal: 5000 } });
  const t = A.effectiveTarget(db, '2027-01-02');
  assert.equal(t.carry, 0);
  db.last_checkin = '2027-01-01'; db.checkins = [{ date: '2027-01-01' }];
  db.log_entries.push({ id: 'z', date: '2027-01-02', computed_macros: { kcal: 4000 } });
  assert.ok(A.effectiveTarget(db, '2027-01-03').carry < 0, 'and works as normal from there');
});

test('the check-in waits for the first day home, however long the trip', () => {
  assert.equal(A.nextCheckinDueISO(account([])), '2027-01-01');
  assert.equal(A.nextCheckinDueISO(account([trip({ pause: true })])), '2027-01-02');
  assert.equal(A.nextCheckinDueISO(account([trip({ pause: true, end: '2027-01-31' })])), '2027-02-01');
  assert.equal(A.checkinStatus(account([trip({ pause: true })]), '2027-01-01').due, false);
  assert.equal(A.nextCheckinDueISO(account([trip()])), '2027-01-01', 'windows without the flag are untouched');
});

test('set my own calories, start to finish, on a Maintain goal', () => {
  const db = account([]);
  db.last_checkin = A.Store.todayISO(); db.checkins = [{ date: db.last_checkin }]; db.targets[0].effective_date = '2020-01-01';
  const m = mount(A.WeekAheadFlow, { db, update: (fn) => fn(db), showToast() {}, isPremium: true, compact: true, onDone() {} });
  try {
    m.click("Yes, something's on").click('Away or travelling').click("That's the one");
    assert.ok(/My usual, 2,758 kcal/.test(m.text), m.text.slice(0, 300));
    assert.ok(!/kg a week/.test(m.text), 'no pace is asked of somebody maintaining');
    m.click('Set my own calories');
    m.type(m.host.querySelector('input[type=number]'), '900');
    assert.ok(/The lowest I will set/.test(m.text));
    m.type(m.host.querySelector('input[type=number]'), '2200');
    assert.ok(/558 less than your usual 2,758/.test(m.text), m.text.slice(0, 300));
    m.click("That's the one");
    m.click(m.text.match(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+/)[0]);
    assert.ok(/Your big day comes to 2,750/.test(m.text) && /others stay at 2,200/.test(m.text), m.text.slice(0, 400));
    m.click('Cover it');
    assert.ok(/others drop to about/.test(m.text), m.text.slice(0, 400));
    m.click('Stay put').click("That's them");
    assert.ok(/Evening out and your check-in wait until/.test(m.text), m.text.slice(0, 400));
    const shown = (m.text.match(/(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*(\d{4})/g) || []).map(x => +x.slice(-4));
    m.click('Sounds good');
    const w = db.week_plans[0];
    assert.equal(w.dayKcal, 2200); assert.equal(w.highFree, true); assert.equal(w.pause, true); assert.equal(w.hold, false);
    assert.deepEqual(shown, kcals(db, A.datesBetween(w.start, w.end)));
  } finally { m.unmount(); }
});

test("What's coming up and Weekly shape quote the number, not a pace", () => {
  const today = A.Store.todayISO();
  const db = account([trip({ start: today, end: A.shiftISO(today, 4), highDays: [A.shiftISO(today, 1)], highFree: true, pause: true })]);
  const r = render(A.WeekPlansScreen, { db, update() {}, onBack() {}, showToast() {}, isPremium: true });
  assert.ok(r.has('2,200 kcal a day') && r.has('1 big day on top'), r.text.slice(0, 400));
  assert.ok(!/null/.test(r.text));
});
