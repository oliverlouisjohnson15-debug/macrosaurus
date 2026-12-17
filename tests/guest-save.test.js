'use strict';
// Guest accounts and saving with an emailed link (design-plans/48). A first run ends in an anonymous
// account with the plan already in it; saving is one email field, later, from Today or You, and
// Premium asks for it because billing needs an email. These pin down which call each kind of link
// makes, what a refusal is called, and what a guest is shown in place of a password and Sign out.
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
    updateUser: (a, b) => { calls.push(['updateUser', a, b]); return Promise.resolve({ data: {}, error: null }); },
    signInWithOtp: (a) => { calls.push(['signInWithOtp', a]); return Promise.resolve({ data: {}, error: null }); },
  } };
}

test('saving a guest adds the email to the account it already has', async () => {
  const c = fakeClient();
  await A.sendEmailLink('link', 'sam@gmail.com', null, c);
  assert.strictEqual(c.calls.length, 1);
  assert.strictEqual(c.calls[0][0], 'updateUser', 'never a new account: what was logged stays put');
  assert.strictEqual(c.calls[0][1].email, 'sam@gmail.com');
  assert.strictEqual(c.calls[0][2].emailRedirectTo, 'https://macrosaurus.test');
});

test('a sign-in link never makes an account; the fallback sign-up carries the plan', async () => {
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

test('refusals are named: already sent, email taken, no such account', () => {
  assert.strictEqual(A.emailLinkError('link', { code: 'over_email_send_rate_limit' }), 'sent');
  assert.strictEqual(A.emailLinkError('signup', { message: 'For security purposes, you can only request this after 40 seconds.' }), 'sent');
  assert.strictEqual(A.emailLinkError('link', { code: 'email_exists' }), 'exists');
  assert.strictEqual(A.emailLinkError('link', { message: 'A user with this email address has already been registered' }), 'exists');
  assert.strictEqual(A.emailLinkError('login', { code: 'otp_disabled', message: 'Signups not allowed for otp' }), 'unknown');
  assert.strictEqual(A.emailLinkError('login', { message: 'Something else' }), null);
  assert.strictEqual(A.emailLinkError('signup', { code: 'email_exists' }), null, 'only a save can collide with an account');
});

test('the Save sheet says why, with no password, and which email a link went to', () => {
  const r = render(A.SaveSheet, { reason: 'today', onClose() {}, onLogin() {} });
  assert.ok(r.has('Save your plan'));
  assert.ok(r.has('Right now your plan lives on this phone only.'));
  assert.ok(r.has('Email me a link') && r.has('No password.'));
  assert.ok(!/type="password"/.test(r.html));
  const p = render(A.SaveSheet, { reason: 'premium', pending: 'sam@gmail.com', onClose() {} });
  assert.ok(p.has('Premium needs a saved account'));
  assert.ok(p.has('A link is on its way to sam@gmail.com'));
});

test('logging in offers an emailed link as well as the password', () => {
  const r = render(A.Auth, { initialMode: 'login' });
  assert.ok(r.has('Email me a sign-in link instead'));
  assert.ok(r.has('Log in') && r.has('Create an account'));
  assert.ok(!r.has('Save my plan'));
});

test('when a guest account cannot start, the plan goes by email instead', () => {
  const r = render(A.GuestFallback, { draft: base({ done: true }), onRetry() {}, onBack() {}, onLogin() {} });
  assert.ok(r.has('One more step'));
  assert.ok(r.has('Email me my plan'));
  assert.ok(r.has('Try again without an email'));
  assert.ok(!/type="password"/.test(r.html));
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

test('You, as a guest: a Save row, and no password or Sign out to lose the plan with', () => {
  const g = render(A.More, youProps({ guest: true, email: null, onSave() {}, onLoginOther() {}, initialScreen: 'account' }));
  assert.ok(g.has('Save your plan') && g.has('Only on this phone till you do'));
  assert.ok(g.has('Log in to another account'));
  assert.ok(!g.has('Sign out') && !g.has('Change password'));
  assert.ok(g.has('Why Olly built Macrosaurus'));
  const saved = render(A.More, youProps({ email: 'sam@gmail.com', initialScreen: 'account' }));
  assert.ok(saved.has('Sign out') && !saved.has('Log in to another account') && !saved.has('Save your plan'));
  const over = render(A.More, youProps({ guest: true, email: null, pendingEmail: 'sam@gmail.com', onSave() {} }));
  assert.ok(over.has('Guest') && over.has('Check sam@gmail.com for the link'));
});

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

test('the last tap on the egg hands the finished draft over', () => {
  A.localStorage.setItem(KEY, JSON.stringify(base({ step: 'egg' })));
  let got = null;
  const ui = mount(A.Onboarding, { signedIn: false, onLogin() {}, onFinish: (d) => { got = d; } });
  try {
    ui.click('This one');
    assert.ok(got && got.done === true, 'App gets a done draft to start the guest account with');
    assert.strictEqual(JSON.parse(A.localStorage.getItem(KEY)).done, true, 'and it is saved, so a reload does not lose it');
  } finally { ui.unmount(); }
});
