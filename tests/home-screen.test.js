'use strict';
/* Add to home screen (design-plans/56). The taps differ in every browser, and the wrong ones are worse
 * than none, so what is pinned here is WHICH steps each browser gets and when the ask stops. */
const test = require('node:test');
const assert = require('node:assert');
const { app, render, mount, React } = require('./helpers/app');
const A = app();

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
const DROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) ';
const way = (ua, x) => { const w = A.installWay(Object.assign({ ua, platform: '', touch: 5 }, x)); return w.os + ':' + w.way; };

test('each browser gets its own steps', () => {
  assert.equal(way(IPHONE + 'Version/18.6 Mobile/15E148 Safari/604.1'), 'iphone:safari');
  assert.equal(way(IPHONE + 'Version/26.0 Mobile/15E148 Safari/604.1'), 'iphone:safari26');
  assert.equal(way(IPHONE + 'CriOS/140.0 Mobile/15E148 Safari/604.1'), 'iphone:ios-other');
  assert.equal(way(IPHONE + 'Mobile/15E148 Instagram 350.0'), 'iphone:inapp');
  assert.equal(way(IPHONE + 'GSA/380.0 Mobile/15E148 Safari/604.1'), 'iphone:inapp');
  assert.equal(way('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15', { platform: 'MacIntel' }), 'ipad:safari');
  assert.equal(way(DROID + 'Chrome/140.0 Mobile Safari/537.36', { canPrompt: true }), 'android:prompt');
  assert.equal(way(DROID + 'Chrome/140.0 Mobile Safari/537.36'), 'android:chrome');
  assert.equal(way(DROID + 'SamsungBrowser/28.0 Chrome/130.0 Mobile Safari/537.36'), 'android:samsung');
  assert.equal(way('Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0'), 'android:firefox');
  assert.equal(way(DROID.replace('Pixel 8)', 'Pixel 8; wv)') + 'Version/4.0 Chrome/140.0 Mobile Safari/537.36'), 'android:inapp');
});
test('a computer is never asked', () => {
  assert.equal(way('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.0 Safari/605.1.15', { platform: 'MacIntel', touch: 0 }), 'null:null');
  assert.equal(way('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36', { canPrompt: true }), 'null:null');
});
test('the screen says the taps, and Android gets the one button', () => {
  const s = render(A.InstallScreen, { os: 'iphone', way: 'safari26', onLater() {} });
  assert.ok(s.has('then Share') && s.has('Add to Home Screen') && s.has('Not now'), s.text);
  const p = render(A.InstallScreen, { os: 'android', way: 'prompt', onLater() {} });
  assert.ok(/<button[^>]*ms-a[^>]*>Add to home screen</.test(p.html), p.html);
  assert.ok(!/<li/.test(p.html));
});
test('an iPhone is told it will have to log in again, with the account to use', () => {
  const s = render(A.InstallScreen, { os: 'iphone', way: 'safari', startAdded: true, email: 'a@b.co', onLater() {} });
  assert.ok(s.has('it asks you to log in') && s.has('a@b.co'), s.text);
  assert.ok(!render(A.InstallScreen, { os: 'android', way: 'chrome', startAdded: true, email: 'a@b.co', onLater() {} }).has('log in'));
});

function onPhone(fn) {
  const nav = A.navigator, old = Object.getOwnPropertyDescriptor(nav, 'userAgent');
  Object.defineProperty(nav, 'userAgent', { value: IPHONE + 'Version/26.0 Mobile/15E148 Safari/604.1', configurable: true });
  A.localStorage.clear();
  try { fn(); } finally { if (old) Object.defineProperty(nav, 'userAgent', old); else delete nav.userAgent; delete nav.standalone; A.localStorage.clear(); }
}
const gate = (db, x) => mount(A.InstallGate, Object.assign({ db, update() {}, hold: false }, x));
test('it asks on opening, "Not now" holds it for the day, and the Home strip stays', () => onPhone(() => {
  const g = gate({}); assert.ok(g.has('Add Macrosaurus to your home screen')); g.click('Not now'); assert.equal(g.text, ''); g.unmount();
  const again = gate({}); assert.equal(again.text, ''); again.unmount();
  const strip = mount(A.InstallStrip, { db: {} }); assert.ok(strip.has('Add to your home screen')); strip.unmount();
  A.localStorage.setItem('mac_install_later_day', '2020-01-01');
  const tomorrow = gate({}); assert.ok(tomorrow.has('Add Macrosaurus')); tomorrow.unmount();
}));
test('it waits its turn', () => onPhone(() => { const g = gate({}, { hold: true }); assert.equal(g.text, ''); g.unmount(); }));
test('saying it is added shows the last step and clears the strip', () => onPhone(() => {
  const g = gate({}); g.click('added it'); assert.ok(g.has('Now open it from your home screen')); g.unmount();
  const strip = mount(A.InstallStrip, { db: {} }); assert.equal(strip.text, ''); strip.unmount();
}));
test('opened from the icon it asks nothing and records it on the account', () => onPhone(() => {
  A.navigator.standalone = true;
  const db = {}; const g = gate(db, { update: (f) => f(db) });
  assert.equal(g.text, ''); assert.equal(db.onboarding.homeApp.iphone, true); g.unmount();
  delete A.navigator.standalone;
  const safari = gate(db); assert.equal(safari.text, '', 'the same account in Safari is not asked again'); safari.unmount();
}));
test('a merge keeps every device that has added it', () => {
  const S = A.Store, a = S.defaultState(), b = S.defaultState();
  a._rev = 1; b._rev = 2; a.onboarding.homeApp = { iphone: true }; b.onboarding.homeApp = { android: true };
  assert.deepEqual(JSON.parse(JSON.stringify(S.mergeStates(a, b).onboarding.homeApp)), { iphone: true, android: true });
});
