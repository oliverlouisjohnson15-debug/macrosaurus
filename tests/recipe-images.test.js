'use strict';
// Recipe pictures leave the synced state for private storage. What must hold: a picture is only let go
// of once its upload has landed, the same picture always gets the same name, and it can be read back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Rcp = require('../app/recipe.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'app.jsx'), 'utf8');

const A = 'data:image/jpeg;base64,' + Buffer.from('picture a').toString('base64');
const B = 'data:image/png;base64,' + Buffer.from('picture b').toString('base64');

function pipeline(storage, idb) {
  const a = src.indexOf("const IMG_BUCKET = 'recipe-images'"), b = src.indexOf('function localLoad(uid)', a);
  assert.ok(a > 0 && b > a);
  const toUrl = async (blob) => 'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
  return new Function('supa', 'idbGet', 'idbSet', 'fileToDataURL', src.slice(a, b) + 'return { loadRecipeImage, storeRecipeImage };')(
    { storage: { from: () => storage } }, async k => idb.get(k) || null, async (k, v) => { idb.set(k, v); return true; }, toUrl);
}
function bucket() {
  const files = new Map();
  return {
    files, downloads: 0,
    async upload(p, blob) { if (files.has(p)) return { error: { statusCode: '409', message: 'The resource already exists' } }; files.set(p, blob); return { data: {}, error: null }; },
    async download(p) { this.downloads++; return files.has(p) ? { data: files.get(p) } : { data: null, error: { message: 'Object not found' } }; },
  };
}

test('only inlined pictures are picked up, each once', () => {
  const recipes = [{ thumbnail: A }, { thumbnail: A, photo: B }, { thumbnail: 'https://x.test/a.jpg' }, { thumbnail: 'img:u/1.jpg' }, { thumbnail: null }, null];
  assert.deepEqual(Rcp.inlineImages(recipes), [A, B]);
  assert.deepEqual(Rcp.inlineImages(undefined), []);
});

test('swapping goes by the picture, so one replaced mid-upload is left alone', () => {
  const recipes = [{ thumbnail: A }, { photo: B, thumbnail: A }];
  assert.equal(Rcp.swapImages(recipes, { [A]: 'img:u/a.jpg' }), 2);
  assert.deepEqual(recipes, [{ thumbnail: 'img:u/a.jpg' }, { photo: B, thumbnail: 'img:u/a.jpg' }]);
});

test('a stored picture reads back identical on a device that has never seen it', async () => {
  const s = bucket();
  const ref = await pipeline(s, new Map()).storeRecipeImage('user-1', A);
  assert.match(ref, /^img:user-1\/[0-9a-f]{64}\.jpg$/);
  const idb = new Map(), other = pipeline(s, idb);
  assert.equal(await other.loadRecipeImage(ref), A);
  assert.equal(await other.loadRecipeImage(ref), A);
  assert.equal(s.downloads, 1);
  assert.equal(idb.get(ref), A);   // kept on the device, so it shows offline
});

test('a second device storing the same picture gets the same name', async () => {
  const s = bucket();
  assert.equal(await pipeline(s, new Map()).storeRecipeImage('u', B), await pipeline(s, new Map()).storeRecipeImage('u', B));
  assert.equal(s.files.size, 1);
});

test('a failed upload gives no reference, so the recipe keeps its picture', async () => {
  const refuse = { upload: async () => ({ error: { statusCode: '500', message: 'nope' } }) };
  const drop = { upload: async () => { throw new TypeError('Failed to fetch'); } };
  assert.equal(await pipeline(refuse, new Map()).storeRecipeImage('u', A), null);
  assert.equal(await pipeline(drop, new Map()).storeRecipeImage('u', A), null);
});

test('a missed download is tried again', async () => {
  const s = bucket(), p = pipeline(s, new Map());
  assert.equal(await p.loadRecipeImage('img:u/none.jpg'), '');
  await p.loadRecipeImage('img:u/none.jpg');
  assert.equal(s.downloads, 2);
});
