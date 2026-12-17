'use strict';
// First-run onboarding (design-plans/43-goal-first-onboarding.md): goal first, one question per
// screen, the plan before the price, the account last. These pin down which screens each path walks,
// that the answers survive a reload, that they make the same plan the Wizard would, and that the
// screens which sell say what is true (the Stripe trial, the offer's real price).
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
  activityLevel: 'moderate', gw: '80', gst: '', glb: '', rate: 0.5, notYet: false, committed: null,
  wantsReminders: false, species: 'doux', planPick: 'annual', planChoice: null, offerShownAt: null, done: false,
}, extra || {});
const show = (draft, props) => { A.localStorage.setItem(KEY, JSON.stringify(draft)); return render(A.Onboarding, Object.assign({ signedIn: false, onLogin() {}, offerEligible: true }, props || {})); };

beforeEach(() => { A.localStorage.clear(); });

test('losing fat walks every screen, account last', () => {
  same(A.onboardingSteps(base(), { signedIn: false, push: true, offer: true }), [
    'goal', 'fit', 'why', 'familiarity', 'sex', 'age', 'height', 'weight', 'activity', 'target', 'pace',
    'working', 'plan', 'commit', 'remind', 'egg', 'proof', 'premium', 'account']);
});

test('holding weight skips the goal weight and the pace, and the founder story is for fat loss', () => {
  const s = A.onboardingSteps(base({ goalType: 'maintain' }), { signedIn: false, push: true });
  assert.ok(s.indexOf('target') < 0 && s.indexOf('pace') < 0);
  assert.ok(s.indexOf('proof') < 0, 'no quotes for maintain, so no proof screen');
  const g = A.onboardingSteps(base({ goalType: 'gain' }), { signedIn: false, push: true });
  assert.ok(g.indexOf('pace') > 0 && g.indexOf('proof') < 0);
});

test('signed in already: no account screen. No push here: no reminders screen', () => {
  const s = A.onboardingSteps(base(), { signedIn: true, push: false });
  assert.strictEqual(s[s.length - 1], 'premium');
  assert.ok(s.indexOf('remind') < 0);
});

test('"Not yet" adds the one reassurance screen, and the offer only follows "Continue with Free"', () => {
  const s = A.onboardingSteps(base({ notYet: true, offerShownAt: '2026-12-04T10:00:00Z' }), { signedIn: false, offer: true });
  assert.strictEqual(s[s.indexOf('commit') + 1], 'notyet');
  same(s.slice(-3), ['premium', 'offer', 'account']);
  assert.ok(A.onboardingSteps(base({ offerShownAt: '2026-12-04T10:00:00Z' }), { offer: false }).indexOf('offer') < 0, 'never where it cannot be honoured');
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

test('activity rows and pace segments carry their calories before they are picked', () => {
  const act = show(base({ step: 'activity' }));
  assert.ok(act.has('Daily target at a steady pace.'));
  assert.strictEqual((act.html.match(/kcal/g) || []).length >= 5, true);
  const pace = show(base({ step: 'pace' }));
  assert.ok(pace.has('Gentle') && pace.has('Steady') && pace.has('Faster'));
  assert.ok(pace.has('Most people keep going longest on steady.'));
});

test('the plan says back the goal, the why and the date', () => {
  const r = show(base({ step: 'plan' }));
  assert.ok(r.has('To lose fat, because you want to feel confident in your body.'));
  assert.ok(/Around .*80\.0 kg.* by /.test(r.text));
  assert.ok(r.has('How I worked this out'));
});

test('commit names the goal and the why; "Not yet" is answered kindly', () => {
  assert.ok(show(base({ step: 'commit' })).has('Ready to commit to lose fat? You said you want to feel confident in your body.'));
  const n = show(base({ step: 'notyet', notYet: true }));
  assert.ok(n.has('OK, just today') && n.has("Actually, I'm in"));
});

test('the founder screen quotes Olly as written, with the disclaimer', () => {
  const r = show(base({ step: 'proof' }));
  assert.ok(r.has('I went from 99 kg to 82 kg in about six months'));
  assert.ok(r.has('Olly, founder'));
  assert.ok(r.has('Results vary from person to person.'));
  assert.ok(r.html.indexOf('/img/founder-before.jpg') > 0 && r.html.indexOf('/img/founder-after.jpg') > 0);
});

test('Premium is paid first, says the Stripe trial truthfully, and still offers Free', () => {
  const r = show(base({ step: 'premium' }));
  assert.ok(r.has('Start your plan to lose fat'));
  assert.ok(r.has('7 days free, then £39.99 a year. Cancel anytime in Settings.'));
  assert.ok(r.has('Continue with Free'));
  assert.ok(!r.has('£39.99 today'));
  const m = show(base({ step: 'premium', planPick: 'monthly' }));
  assert.ok(m.has('7 days free, then £4.99 a month.'));
});

test('the offer shows the real price, the struck list price and a live countdown', () => {
  const at = new Date(Date.now() - 3600e3).toISOString();
  A.localStorage.setItem('ms_onboard_offer_at', at);
  const r = show(base({ step: 'offer', offerShownAt: at }));
  assert.ok(r.has('Claim £29.99 first year'));
  assert.ok(r.has('No thanks, start free'));
  assert.ok(r.has('Renews at £39.99 a year after that.'));
  assert.ok(r.has('1d 22h left') || r.has('1d 23h left'), 'about 47 hours left: ' + r.text);
});

test('the account screen saves the plan with one password and a way to log in', () => {
  const r = render(A.Auth, { save: true, draft: base({ done: true }) });
  assert.ok(r.has('Save your plan'));
  assert.ok(r.has('Save my plan'));
  assert.ok(r.has('Log in instead'));
  assert.ok(!r.has('Confirm password'));
  assert.ok(r.has('Show'));
});

// From testing the live flow (Dec 2026).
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
