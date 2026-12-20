'use strict';
// Eating out, second half: a dish picked off a menu is a FORECAST, and a photo of the plate settles
// it (design-plans/47).
//
// What these guard is the hand-over between the two. The menu knew things about the dish - where it
// was, how it was described, whether the figure was the chain's measured one - and every one of those
// used to be dropped on the floor at logging, so the plate photo was read blind. Nothing in the UI
// shows whether that context made it into the prompt, so it is pinned here.
const { test } = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const E = require('../app/engine.js');
const M = require('../app/menu.js');

const ROOT = path.join(__dirname, '..');

const dish = (over) => Object.assign({
  name: 'Chicken katsu curry', description: 'Panko chicken, curry sauce, sticky rice, pickled slaw',
  published: false, kcal: 980, kcal_low: 820, kcal_high: 1150, tweak: 'Ask for the sauce on the side',
  protein_g: 48, carbs_g: 120, fat_g: 32, fiber_g: 6, confidence: 'medium', items: [],
}, over || {});

const entry = (ctx, over) => Object.assign({
  id: 'e1', ref_type: 'food', name: 'Chicken katsu curry', qty_label: '1 portion', source: 'ai_estimate',
  computed_macros: { kcal: 980, protein: 48, carbs: 120, fat: 32, fiber: 6 },
  est_ctx: ctx,
}, over || {});

const ctxOf = (over, opts) => M.contextFor(dish(over), Object.assign({ place: 'Wagamama' }, opts || {}));

// ---- what the menu knew -------------------------------------------------------------------------

test('a menu pick keeps the place, the menu\'s words, the range and whether it was published', () => {
  const c = ctxOf({}, { section: 'Mains', forecast: { kcal: 980.4, protein: 48, carbs: 120, fat: 32 } });
  assert.strictEqual(c.kind, 'menu');
  assert.strictEqual(c.place, 'Wagamama');
  assert.strictEqual(c.dish, 'Chicken katsu curry');
  assert.match(c.description, /pickled slaw/);
  assert.strictEqual(c.section, 'Mains');
  assert.strictEqual(c.published, false);
  assert.strictEqual(c.kcal_low, 820);
  assert.strictEqual(c.kcal_high, 1150);
  assert.deepStrictEqual(c.forecast, { kcal: 980, protein: 48, carbs: 120, fat: 32 });
});

test('long menu text is capped, so it can never bloat the synced diary', () => {
  const c = ctxOf({ description: 'x '.repeat(400), name: 'y'.repeat(300) });
  assert.ok(c.description.length <= 240, c.description.length);
  assert.ok(c.dish.length <= 120);
});

test('no dish, no context', () => {
  assert.strictEqual(M.contextFor(null), null);
});

// ---- which settle prompt -------------------------------------------------------------------------

test('only an unsettled AI estimate from a menu is a forecast', () => {
  assert.strictEqual(E.isMenuForecast(entry(ctxOf())), true);
  assert.strictEqual(E.isMenuForecast(entry(ctxOf(), { photo_updated_at: 1 })), false, 'settled');
  assert.strictEqual(E.isMenuForecast(entry(undefined)), false, 'no menu context');
  assert.strictEqual(E.isMenuForecast(entry(ctxOf(), { source: 'cofid' })), false, 'measured food');
  assert.strictEqual(E.isMenuForecast(entry(ctxOf(), { is_alcohol: true })), false, 'alcohol');
});

test('settle kinds: published, menu, plain', () => {
  assert.strictEqual(E.settleKind(entry(ctxOf({ published: true }))), 'published');
  assert.strictEqual(E.settleKind(entry(ctxOf())), 'menu');
  assert.strictEqual(E.settleKind(entry(undefined)), 'plain');
});

test('an entry with no menu context gets exactly the re-estimate it always did', () => {
  const s = E.settlePrompt(entry(undefined), { photos: 1, note: 'came with chips' });
  assert.ok(s.startsWith('Context: food or drink consumed in England. This is a RE-ESTIMATE'), s);
  assert.ok(s.includes('The attached photo shows the real food and settles this'), s);
  assert.ok(s.includes('work out the portion and the components from the photo rather than from those figures'), s);
  assert.ok(s.includes('They add: "came with chips"'), s);
  assert.ok(s.includes(E.priorEstimateBrief(entry(undefined))), 'the diary brief is still sent');
});

test('an estimated menu dish: the menu says what, the photo says how much', () => {
  const s = E.settlePrompt(entry(ctxOf({}, { section: 'Mains' })), { photos: 2 });
  assert.ok(s.includes('at Wagamama'), s);
  assert.ok(s.includes('"Panko chicken, curry sauce, sticky rice, pickled slaw"'), 'the menu\'s own words');
  assert.ok(s.includes('listed under "Mains"'), s);
  assert.ok(s.includes('between 820 and 1150 kcal'), 'the forecast range');
  assert.ok(/description for WHAT is on the plate/.test(s), s);
  assert.ok(/photo for HOW MUCH/.test(s), s);
  assert.ok(/downwards as readily as upwards/.test(s), 'no thumb on the scale');
  assert.ok(s.includes('The attached photos show'), 'plural for two photos');
  assert.ok(!/PUBLISHED nutrition for this dish/.test(s), 'not told it was measured');
});

test('a published chain dish is adjusted for what the photo shows, never re-derived', () => {
  const s = E.settlePrompt(entry(ctxOf({ published: true })), { photos: 1 });
  assert.ok(s.includes('Wagamama\'s PUBLISHED nutrition for this dish, which was measured'), s);
  assert.ok(/only for differences you can actually see/.test(s), s);
  assert.ok(/return the published figures unchanged/.test(s), s);
  assert.ok(!/photo for HOW MUCH/.test(s), 'the photo does not get to re-weigh a measured dish');
});

test('restaurant plates are not used as a ruler, at a restaurant only', () => {
  assert.ok(/take your scale from the cutlery/.test(E.settlePrompt(entry(ctxOf()), { photos: 1 })));
  assert.ok(!/cutlery/.test(E.settlePrompt(entry(undefined), { photos: 1 })), 'home meals keep the plate anchor');
});

test('a dish with no description still settles, without an empty quote', () => {
  const s = E.settlePrompt(entry(ctxOf({ description: '' })), { photos: 1 });
  assert.ok(!s.includes('""'), s);
  assert.ok(!/menu's own description/.test(s), s);
});

test('the words matched against the food tables include the menu description', () => {
  const w = E.settleWords(entry(ctxOf()), 'extra rice');
  assert.ok(w.includes('Chicken katsu curry') && w.includes('pickled slaw') && w.includes('extra rice'), w);
  assert.strictEqual(E.settleWords(entry(undefined), ''), 'Chicken katsu curry');
});

// ---- copies are not the meal that arrives --------------------------------------------------------

test('a copy or duplicate drops the menu context, the original keeps it', () => {
  const e = entry(ctxOf());
  const c = E.copyableEntry(e, { id: 'e2', date: '2026-12-21' });
  assert.strictEqual(c.est_ctx, undefined);
  assert.strictEqual(c.id, 'e2');
  assert.strictEqual(c.date, '2026-12-21');
  assert.strictEqual(c.name, e.name);
  assert.ok(e.est_ctx, 'the original is untouched');
  assert.strictEqual(E.isMenuForecast(c), false);
});

// ---- your plates come first ----------------------------------------------------------------------

const settled = (place, dishName, kcal, at, over) => entry(Object.assign(ctxOf({ name: dishName }, { place: place }), {
  settled: { at: at, eaten: 1, plate: { kcal: kcal, protein: 50, carbs: 110, fat: 40, fiber: 5 } },
}), Object.assign({ id: 'p' + at, photo_updated_at: at }, over || {}));

test('a settled dish is remembered at its place, newest settle winning', () => {
  const mem = E.platesMemory([
    settled('Wagamama', 'Chicken katsu curry', 1010, 1),
    settled('Wagamama', 'Chicken Katsu Curry', 1100, 3),
    settled('Wagamama', 'chicken katsu curry', 1050, 2),
  ]);
  assert.strictEqual(mem.length, 1);
  assert.strictEqual(mem[0].count, 3);
  assert.strictEqual(mem[0].plate.kcal, 1100);
});

test('a chain matches across its branches, an independent only by its own name', () => {
  const mem = E.platesMemory([settled('Wagamama', 'Chicken katsu curry', 1100, 1), settled('The Plough', 'Fish and chips', 1200, 2)]);
  assert.ok(E.plateFor(mem, 'Wagamama Leeds', 'Chicken katsu curry'));
  assert.ok(E.plateFor(mem, 'Plough, Harborne', 'Fish & chips'));
  assert.strictEqual(E.plateFor(mem, 'Dishoom', 'Chicken katsu curry'), null, 'another restaurant');
  assert.strictEqual(E.plateFor(mem, 'Wagamama', 'Chicken katsu'), null, 'a different dish');
  assert.strictEqual(E.plateFor(mem, 'Wagamama', 'Large chicken katsu curry'), null, 'a size is a different plate');
  assert.strictEqual(E.plateFor(mem, '', 'Chicken katsu curry'), null, 'no place, no match');
});

test('unsettled forecasts and entries without a place are not remembered', () => {
  const unsettled = entry(ctxOf());
  const noPlace = settled('', 'Chicken katsu curry', 1100, 1);
  assert.strictEqual(E.platesMemory([unsettled, noPlace, entry(undefined)]).length, 0);
});

test('your plate replaces the forecast on the menu, and says what it replaced', () => {
  const mem = E.platesMemory([settled('Wagamama', 'Chicken katsu curry', 1100, 1)]);
  const out = M.applyMemory([dish(), dish({ name: 'Yasai pad thai', kcal: 700 })], n => E.plateFor(mem, 'Wagamama', n));
  assert.strictEqual(out[0].kcal, 1100);
  assert.strictEqual(out[0].fat_g, 40);
  assert.deepStrictEqual(out[0].mine, { count: 1, forecast_kcal: 980 });
  assert.strictEqual(out[1].kcal, 700, 'other dishes untouched');
  assert.strictEqual(out[1].mine, undefined);
  // And it is ranked, and confirmed, on your number.
  assert.strictEqual(M.rank(out, 'light', null)[0].name, 'Yasai pad thai');
  const est = M.toEstimate(out[0]);
  assert.strictEqual(est.kcal, 1100);
  assert.strictEqual(est.confidence, 'high');
  assert.match(est.assumptions, /your photo/);
});

test('no lookup, no change', () => {
  const list = [dish()];
  assert.strictEqual(M.applyMemory(list, null), list);
});

test('the forecast range held, or did not', () => {
  const c = ctxOf();
  assert.strictEqual(E.rangeHit(c, 900), true);
  assert.strictEqual(E.rangeHit(c, 1300), false);
  assert.strictEqual(E.rangeHit({ kcal_low: 0, kcal_high: 0 }, 900), null, 'no range, no verdict');
});

// ---- billing ------------------------------------------------------------------------------------

test('a settle is still billed as a meal estimate, and only a meal estimate settle is free', () => {
  // The settle call sends AI_PROMPT as its cached prefix, and the proxy classifies by that signature.
  const prompts = readFileSync(path.join(ROOT, 'app', 'src', 'prompts.jsx'), 'utf8');
  const { AI_PROMPT } = new Function(prompts + '\n return { AI_PROMPT };')();
  assert.ok(AI_PROMPT.includes('UK nutrition estimator'));
  const proxy = readFileSync(path.join(ROOT, 'supabase', 'functions', 'ai-proxy', 'index.ts'), 'utf8');
  assert.ok(proxy.includes("if (p.includes('UK nutrition estimator')) return 'meal';"));
  assert.ok(proxy.includes("settleId && feature === 'meal' && hop === 0"), 'free settle is meal-only and first-hop only');
  assert.ok(/settleCap = Number\(cfg\?\.free_ai_monthly/.test(proxy), 'capped at the free allowance');
  assert.ok(proxy.includes('!isPremium && !tasteClaimed && !settleClaimed'), 'a claimed settle skips the free-limit gate');
  const mig = readFileSync(path.join(ROOT, 'supabase', 'migrations', '20261220120000_free_settles.sql'), 'utf8');
  assert.match(mig, /primary key \(user_id, settle_id\)/, 'one free settle per entry');
  assert.match(mig, /enable row level security/);
  assert.ok(!/create policy/.test(mig), 'server-only: no client policies');
});
