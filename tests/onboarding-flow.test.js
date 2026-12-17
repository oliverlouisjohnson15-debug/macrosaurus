'use strict';
// First-run onboarding (design-plans/48-onboarding-overhaul, after 43): seven questions, the plan
// with its goal weight and pace set in place, the egg, then Today on a guest account. These pin down
// the screens it walks, that a draft from the longer flow still resumes, that the answers survive a
// reload and make the same plan the Wizard would, and that nothing is sold on the way in.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { app, render } = require('./helpers/app.js');

const A = app();
const E = A.Engine;
// Arrays made inside the app's context are not reference-equal to this realm's, so compare as JSON.
const same = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));
const KEY = 'ms_onboarding_draft_v1';
const base = (extra) => Object.assign({
  v: 1, step: 'goal', goalType: 'cut', why: 'confident', newbie: true, sex: 'male', age: 34,
  height_unit: 'cm', heightCm: '180', ft: '', inch: '', weight_unit: 'kg', weightKg: '90', st: '', lb: '',
  activityLevel: 'moderate', gw: '80', gst: '', glb: '', rate: 0.5, committed: null,
  wantsReminders: false, species: 'doux', planPick: 'annual', planChoice: null, offerShownAt: null, done: false,
}, extra || {});
const show = (draft, props) => { A.localStorage.setItem(KEY, JSON.stringify(draft)); return render(A.Onboarding, Object.assign({ signedIn: false, onLogin() {} }, props || {})); };

beforeEach(() => { A.localStorage.clear(); });

test('every goal walks the same screens: seven questions, the plan, the egg, then the account', () => {
  same(A.onboardingSteps(false).slice(-3), ['plan', 'egg', 'account']);
  same(A.onboardingSteps(true), ['goal', 'why', 'sex', 'age', 'height', 'weight', 'activity', 'working', 'plan', 'egg']);
  same(A.onboardingPhases().map(p => p.l), ['Your goal', 'About you', 'Your plan']);
  // every screen is in exactly one phase
  same(A.onboardingPhases().reduce((a, p) => a.concat(p.ids), []), A.onboardingSteps(false));
});

test('a draft left on a screen that no longer exists resumes on the plan, or at the goal', () => {
  for (const old of ['fit', 'familiarity', 'target', 'pace', 'commit', 'notyet', 'remind', 'proof', 'premium', 'offer']) {
    assert.strictEqual(A.onboardingResumeStep(base({ step: old }), false), 'plan', old);
  }
  assert.strictEqual(A.onboardingResumeStep(base({ step: 'account' }), false), 'account');
  assert.strictEqual(A.onboardingResumeStep(base({ step: 'account' }), true), 'egg', 'signed in, there is no account screen');
  assert.strictEqual(A.onboardingResumeStep(base({ step: 'fit', sex: null, activityLevel: null }), false), 'goal');
  assert.strictEqual(A.onboardingResumeStep(base({ step: 'weight' }), false), 'weight');
  assert.ok(show(base({ step: 'premium' })).has('Your plan is ready'), 'opens on the plan, not a blank screen');
  assert.ok(show(base({ step: 'familiarity', goalType: null, sex: null, activityLevel: null })).has("What's your goal?"));
});

test('new drafts assume someone new to macros; the question is gone', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'src', 'app.jsx'), 'utf8');
  assert.ok(/const ONBOARD_DRAFT0 = \{\s*v: 1, step: 'goal', goalType: null, why: null, newbie: true,/.test(src));
  assert.ok(/newToTracking: dr\.newbie !== false/.test(src), 'an old draft that said "tracked before" still counts');
  assert.ok(!show(base({ step: 'why' })).has('How well do you know macros?'));
});

test('the draft survives a reload', () => {
  A.saveOnboardingDraft(base({ step: 'weight' }));
  const d = A.loadOnboardingDraft();
  assert.strictEqual(d.step, 'weight');
  assert.strictEqual(d.goalType, 'cut');
  A.clearOnboardingDraft();
  assert.strictEqual(A.loadOnboardingDraft(), null);
  // and the screen opens where it was left
  assert.ok(show(base({ step: 'weight' })).has('What do you weigh today?'));
});

test('the answers make the same plan the Wizard would', () => {
  const p = A.onboardingProfile(base());
  assert.strictEqual(p.weightKg, 90);
  assert.strictEqual(p.heightCm, 180);
  assert.strictEqual(p.goalWeightKg, 80);
  assert.strictEqual(p.proteinMode, 'adaptive');
  // Wizard's own path: the same form through the same helper
  const w = A.deriveProfile(Object.assign({}, p, { weightKg: '90', heightCm: '180', age: '34' }), { gw: '80' });
  assert.strictEqual(E.computeInitialTargets(w).kcal, E.computeInitialTargets(p).kcal);
  // stones and pounds, and a goal on the wrong side is dropped
  const st = A.onboardingProfile(base({ weight_unit: 'st_lb', weightKg: '', st: '14', lb: '2', gw: '', gst: '15', glb: '0' }));
  assert.ok(Math.abs(st.weightKg - 89.8) < 0.1);
  assert.strictEqual(st.goalWeightKg, null);
  // 10 kg at 0.5 a week is 20 weeks
  assert.strictEqual(A.projectGoal(p, 0.5, Date.parse('2026-12-04T12:00:00Z')).weeks, 20);
});

test('the first screen asks the goal, with a way in for people who have an account', () => {
  const r = show(base({ step: 'goal', goalType: null }));
  assert.ok(r.has("What's your goal?"));
  assert.ok(r.has('Lose fat') && r.has('Build muscle') && r.has('Eat better, hold my weight'));
  assert.ok(r.has('I already have an account'));
  assert.ok(!render(A.Onboarding, { signedIn: true }).has('I already have an account'));
});

test('activity rows and the pace on the plan carry their calories before they are picked', () => {
  const act = show(base({ step: 'activity' }));
  assert.ok(act.has('Daily target at a steady pace.'));
  assert.strictEqual((act.html.match(/kcal/g) || []).length >= 5, true);
  const pace = show(base({ step: 'plan' }));
  assert.ok(pace.has('Gentle') && pace.has('Steady') && pace.has('Faster'));
  assert.ok(pace.has('Most people keep going longest on steady.'));
  for (const r of [0.25, 0.5, 0.75]) {
    const k = E.computeInitialTargets(A.onboardingProfile(base({ rate: r }))).kcal;
    assert.ok(pace.text.indexOf(k + ' kcal') >= 0, 'pace ' + r + ' priced at ' + k);
  }
});

test('the plan says back the goal, the why and the date', () => {
  const r = show(base({ step: 'plan' }));
  assert.ok(r.has('To lose fat, because you want to feel confident in your body.'));
  assert.ok(/Around .*80\.0 kg.* by /.test(r.text));
  assert.ok(r.has('How I worked this out'));
});

test('a goal weight in st/lb reads back as typed, not via a rounded kg', () => {
  const r = show(base({ step: 'plan', weight_unit: 'st_lb', weightKg: '', st: '15', lb: '4', gw: '', gst: '13', glb: '0' }));
  assert.ok(/Around 13 st by /.test(r.text), r.text.slice(0, 400));
  const r2 = show(base({ step: 'plan', weight_unit: 'st_lb', weightKg: '', st: '15', lb: '4', gw: '', gst: '12', glb: '7' }));
  assert.ok(/Around 12 st 7 lb by /.test(r2.text));
});

test('below the calorie floor a faster pace does not promise an earlier date', () => {
  // A small, sedentary woman: Steady and Faster both land on (or near) the floor.
  const d = { sex: 'female', age: 40, heightCm: '155', weightKg: '60', gw: '52', activityLevel: 'sedentary' };
  const dateOf = (rate) => (show(base(Object.assign({ step: 'plan', rate }, d))).text.match(/ by ([A-Z][a-z]+ \d{4})/) || [])[1];
  const p = A.onboardingProfile(base(Object.assign({ rate: 0.75 }, d)));
  const plan = E.computeInitialTargets(p);
  const real = (plan.estimatedTDEE - plan.kcal) * 7 / 7700;
  assert.ok(real < 0.75, 'the floor bites in this case');
  const honest = A.projectGoal(p, real).when;
  assert.strictEqual(dateOf(0.75), honest);
  assert.notStrictEqual(A.projectGoal(p, 0.75).when, honest, 'the naive date would have been earlier');
});

test('the phone back button steps back a screen instead of leaving the site', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'src', 'app.jsx'), 'utf8');
  const body = src.slice(src.indexOf('function Onboarding('), src.indexOf('function WeighSheet('));
  assert.ok(/useBackClose\(idx > 0 && id !== 'working' \? back : null\)/.test(body));
});

test('the plan sets the goal weight with a stepper, and it can be added or dropped in place', () => {
  const r = show(base({ step: 'plan' }));
  assert.ok(r.has('Goal weight') && r.has('No goal weight'));
  assert.ok(r.html.indexOf('aria-label="Half a kilo less"') > 0 && r.html.indexOf('aria-label="Half a kilo more"') > 0);
  assert.ok(r.has('90.0 kg today'));
  const none = show(base({ step: 'plan', gw: '' }));
  assert.ok(none.has('Add a goal weight') && none.has('It gives the plan a finish date'));
  assert.ok(!/Around .* by /.test(none.text), 'no goal, no date');
  const st = show(base({ step: 'plan', weight_unit: 'st_lb', weightKg: '', st: '15', lb: '4', gw: '', gst: '13', glb: '0' }));
  assert.ok(st.html.indexOf('aria-label="One pound less"') > 0);
});

test('a step that would cross today\'s weight is dimmed and disabled, not corrected after', () => {
  // goal 89.5 kg, today 90: one more half kilo would be today's weight
  const r = show(base({ step: 'plan', gw: '89.5' }));
  assert.ok(/<button[^>]*disabled=""[^>]*aria-label="Half a kilo more"/.test(r.html), 'more is refused');
  assert.ok(!/<button[^>]*disabled=""[^>]*aria-label="Half a kilo less"/.test(r.html), 'less is fine');
  // building muscle: the goal is above, so it is "less" that stops at today
  const g = show(base({ step: 'plan', goalType: 'gain', gw: '90.5' }));
  assert.ok(/<button[^>]*disabled=""[^>]*aria-label="Half a kilo less"/.test(g.html));
});

test('holding weight has no goal weight and no pace on the plan', () => {
  const r = show(base({ step: 'plan', goalType: 'maintain', gw: '' }));
  assert.ok(!r.has('Goal weight') && !r.has('Gentle'));
  assert.ok(r.has('Start my plan'));
});

test('nothing is sold on the way in', () => {
  for (const step of A.onboardingSteps(false)) {
    const t = show(base({ step })).text;
    assert.ok(!/£|Premium|free trial/i.test(t), step + ' mentions a price: ' + t.slice(0, 200));
  }
});

test('the egg asks for no password', () => {
  const r = show(base({ step: 'egg' }));
  assert.ok(r.has('Choose your egg.') && r.has('This one'));
  assert.ok(!r.has('Save my plan') && !r.has('Password'));
});
