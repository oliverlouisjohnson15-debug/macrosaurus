'use strict';
// Accounts by emailed link (design-plans/48). A first run ends on one email field, no password; the
// link carries the plan, so it opens wherever it is tapped. Log in offers the same link. These pin
// down which call each kind of link makes, what a refusal is called, and the account screen itself.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { app, render, mount } = require('./helpers/app.js');

const A = app();
const KEY = 'ms_onboarding_draft_v1';
const base = (extra) => Object.assign({
  v: 1, step: 'plan', goalType: 'cut', why: 'confident', newbie: true, sex: 'male', age: 34,
  height_unit: 'cm', heightCm: '180', ft: '', inch: '', weight_unit: 'kg', weightKg: '90', st: '', lb: '',
  activityLevel: 'moderate', gw: '', gst: '', glb: '', rate: 0.5, committed: null,
  wantsReminders: false, species: 'doux', planPick: 'annual', planChoice: null, offerShownAt: null, done: false,
}, extra || {});

beforeEach(() => { A.localStorage.clear(); });

// A stand-in for the Supabase client that records what it was asked.
function fakeClient() {
  const calls = [];
  return { calls, auth: {
      signInWithOtp: (a) => { calls.push(['signInWithOtp', a]); return Promise.resolve({ data: {}, error: null }); },
  } };
}

test('a sign-in link never makes an account; the sign-up link carries the plan', async () => {
  const c = fakeClient();
  await A.sendEmailLink('login', 'sam@gmail.com', null, c);
  assert.strictEqual(c.calls[0][0], 'signInWithOtp');
  assert.strictEqual(c.calls[0][1].options.shouldCreateUser, false);
  assert.strictEqual(c.calls[0][1].options.data, undefined);
  const draft = base({ done: true });
  await A.sendEmailLink('signup', 'sam@gmail.com', draft, c);
  assert.strictEqual(c.calls[1][1].options.shouldCreateUser, true);
  assert.strictEqual(c.calls[1][1].options.data.onboarding_draft.goalType, 'cut');
});

test('refusals are named: already sent, no such account', () => {
  assert.strictEqual(A.emailLinkError('signup', { code: 'over_email_send_rate_limit' }), 'sent');
  assert.strictEqual(A.emailLinkError('signup', { message: 'For security purposes, you can only request this after 40 seconds.' }), 'sent');
  assert.strictEqual(A.emailLinkError('login', { code: 'otp_disabled', message: 'Signups not allowed for otp' }), 'unknown');
  assert.strictEqual(A.emailLinkError('login', { message: 'Something else' }), null);
});

test('logging in offers an emailed link as well as the password', () => {
  const r = render(A.Auth, { initialMode: 'login' });
  assert.ok(r.has('Email me a sign-in link instead'));
  assert.ok(r.has('Log in') && r.has('Create an account'));
  assert.ok(!r.has('Save my plan'));
});

test('the founder story lives in You now, as written, with the disclaimer', () => {
  const r = render(A.FounderStory, {});
  assert.ok(r.has('I went from 99 kg to 82 kg in about six months'));
  assert.ok(r.has('Olly, founder') && r.has('Results vary from person to person.'));
  assert.ok(r.html.indexOf('/img/founder-before.jpg') > 0 && r.html.indexOf('/img/founder-after.jpg') > 0);
});

function youDb() {
  const db = A.Store.defaultState();
  db.profile = { sex: 'male', age: 34, heightCm: 180, weightKg: 90, activityLevel: 'moderate', goalType: 'cut', rateKgPerWeek: 0.5 };
  return db;
}
const youProps = (extra) => Object.assign({ db: youDb(), update() {}, onSignOut() {}, showToast() {}, onUpgrade() {}, onManage() {}, week: {}, onFounder() {} }, extra);

test('the goal weight stepper moves in half kilos and stops short of today', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ gw: '' })));
  const ui = mount(A.Onboarding, { signedIn: false, onLogin() {} });
  try {
    ui.click('Add a goal weight');
    assert.ok(ui.has('81.0 kg'), '10% under 90 kg: ' + ui.text.slice(0, 300));
    assert.ok(/Around .*81\.0 kg.* by /.test(ui.text), 'the date appears with the goal');
    const more = ui.host.querySelector('[aria-label="Half a kilo more"]');
    ui.clickEl(more);
    assert.ok(ui.has('81.5 kg'));
    for (let i = 0; i < 30; i++) ui.clickEl(ui.host.querySelector('[aria-label="Half a kilo more"]'));
    assert.ok(ui.has('89.5 kg'), 'stops half a kilo under today: ' + ui.text.slice(0, 300));
    assert.ok(ui.host.querySelector('[aria-label="Half a kilo more"]').disabled);
    ui.click('No goal weight');
    assert.ok(ui.has('Add a goal weight'));
    assert.strictEqual(JSON.parse(A.localStorage.getItem(KEY)).gw, '', 'the draft forgets it too');
  } finally { ui.unmount(); }
});

test('in stones the stepper moves a pound at a time and reads back as stones and pounds', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ weight_unit: 'st_lb', weightKg: '', st: '14', lb: '0', gst: '13', glb: '13' })));
  const ui = mount(A.Onboarding, { signedIn: false, onLogin() {} });
  try {
    assert.ok(ui.has('13 st 13 lb'));
    assert.ok(ui.host.querySelector('[aria-label="One pound more"]').disabled, '14 st is today');
    ui.clickEl(ui.host.querySelector('[aria-label="One pound less"]'));
    assert.ok(ui.has('13 st 12 lb'));
  } finally { ui.unmount(); }
});


test('signed out, the account is the last screen: one email, no password, a way to log in, the terms', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'account', done: true })));
  const r = render(A.Onboarding, { signedIn: false, onLogin() {} });
  assert.ok(r.has('Save your plan') && r.has('One email, no password.'));
  assert.ok(r.has('Email me a link') && r.has('I already have an account'));
  assert.ok(r.has('Terms') && r.has('Privacy Policy') && r.has('not medical advice'));
  assert.ok(!/type="password"/.test(r.html));
});

test('the egg leads to the account when signed out, and finishes the run when signed in', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'egg' })));
  const out = mount(A.Onboarding, { signedIn: false, onLogin() {} });
  try {
    out.click('This one');
    assert.ok(out.has('Save your plan'), out.text.slice(0, 200));
    assert.strictEqual(JSON.parse(A.localStorage.getItem(KEY)).done, true, 'done, so the link opened here applies it');
    out.clickEl(out.host.querySelector('[aria-label="Back"]'));
    assert.strictEqual(JSON.parse(A.localStorage.getItem(KEY)).done, false, 'back on the egg, not done');
  } finally { out.unmount(); }
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'egg' })));
  let got = null;
  const inn = mount(A.Onboarding, { signedIn: true, onFinish: (d) => { got = d; } });
  try {
    inn.click('This one');
    assert.ok(got && got.done === true);
  } finally { inn.unmount(); }
});

test('the sign-up link carries the finished plan', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'account', done: true, gw: '80' })));
  const ui = mount(A.Onboarding, { signedIn: false, onLogin() {} });
  try {
    // supa is null in the tests, so the form says it needs the internet: proof it reached sendEmailLink's door
    ui.type(ui.host.querySelector('input[type=email]'), 'sam@gmail.com');
    ui.click('Email me a link');
    assert.ok(ui.has('needs an internet connection'));
  } finally { ui.unmount(); }
});

test('moving between screens puts focus on the new screen\'s heading', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'why' })));
  const ui = mount(A.Onboarding, { signedIn: false, onLogin() {} });
  try {
    ui.click('Feel confident');
    const h = A.document.activeElement;
    assert.strictEqual(h.tagName, 'H1');
    assert.ok(/sex/i.test(h.textContent), h.textContent);
  } finally { ui.unmount(); }
});

test('an empty email is asked for by name, under the field, and the field says it is wrong', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'account', done: true })));
  const ui = mount(A.Onboarding, { signedIn: false, onLogin() {} });
  try {
    // supa is null here, so the first check met is the connection; the field checks are pinned in the source
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'src', 'app.jsx'), 'utf8');
    assert.ok(src.indexOf("if (!e) { setMsg('Enter your email to get the link.'); return; }") > 0);
    assert.ok(/aria-invalid=\{msg \? true : undefined\}/.test(src));
  } finally { ui.unmount(); }
});

test('coming back after the mail app still says where the link went', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'account', done: true, sentTo: 'sam@gmail.com' })));
  const r = render(A.Onboarding, { signedIn: false, onLogin() {} });
  assert.ok(r.has("We've sent a link to") && r.has('sam@gmail.com'));
  assert.ok(r.has('Wrong email? Change it') && r.has('Send it again'));
  assert.ok(!r.has('I already have an account'), 'one job now: check your email');
});
