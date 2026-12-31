'use strict';
// Signing out ends the session on this device only, and a dropped login request says so in words.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'app.jsx'), 'utf8');

test('the Sign out button leaves other devices signed in', () => {
  const line = src.split('\n').find(l => l.includes('async function signOut()'));
  assert.match(line, /auth\.signOut\(\{ scope: 'local' \}\)/);
});

test('a dropped login request reads as a connection problem; other messages pass through', () => {
  const a = src.indexOf('const NET_ERROR_TEXT');
  const b = src.indexOf('// What to put on screen when an AI call fails', a);
  assert.ok(a > 0 && b > a);
  const authErrorText = new Function(src.slice(a, b) + 'return authErrorText;')();
  for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
    assert.match(authErrorText({ message: m }), /^Could not reach Macrosaurus/);
  }
  assert.equal(authErrorText({ message: 'Email rate limit exceeded' }), 'Email rate limit exceeded');
  assert.ok(authErrorText({}).length > 0);
});

test('the login screen never prints a raw error message', () => {
  const a = src.indexOf('async function resendConfirm()');
  const body = src.slice(a, src.indexOf('const pwField = save', a));
  assert.doesNotMatch(body, /setMsg\((e\.message|m)\)/);
});
