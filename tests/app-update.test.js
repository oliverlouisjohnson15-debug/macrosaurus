'use strict';
// A new build has to reach a phone that already has the app. The page knows which build it is (a stamp
// build.mjs writes), the worker says which build is ready, and a difference is the offer to reload.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { app } = require('./helpers/app.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the page and the worker carry the same build, and it is the hash of the page', () => {
  const html = read('index.html'), id = html.match(/<meta name="build" content="([^"]*)" \/>/)[1];
  assert.equal(id, read('sw.js').match(/const VERSION = '([^']*)';/)[1]);
  assert.equal(id, crypto.createHash('sha256').update(html.replace('content="' + id + '"', 'content=""')).digest('hex').slice(0, 12));
});

test('a reload is offered only when a different build is ready', () => {
  const w = app().buildWaiting;
  assert.equal(w('a', 'b', null), true, 'even when the new worker answered first');
  assert.equal(w('a', 'a', null), false);
  assert.equal(w('a', null, null), false, 'a silent worker is not a new build');
  assert.equal(w('a', 'b', 'b'), false, 'never nags about one already reloaded for');
  assert.equal(w('a', 'c', 'b'), true, 'but the next one is offered');
});
