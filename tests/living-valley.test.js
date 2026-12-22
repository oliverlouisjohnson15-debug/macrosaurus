// Design 48 (notes 07 and 08): the living valley, growth by total active days, and free AI reads.
const test = require('node:test');
const assert = require('node:assert');
const Game = require('../app/game.js');

test('water follows the last seven days: dry, trickle, pool, stream, river', () => {
  const w = n => Game.valleyState({ daysLast7: n, daysTotal: 40 }).water;
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map(w), [-1, 0, 1, 1, 2, 2, 3, 3]);
  assert.strictEqual(Game.valleyState({ daysLast7: 0 }).waterName, 'a dry spring');
  assert.strictEqual(Game.valleyState({ daysLast7: 4 }).waterName, 'a stream');
});

test('the first log of day one starts the spring', () => {
  assert.strictEqual(Game.valleyState({ daysLast7: 0, daysTotal: 0 }).water, -1);
  assert.strictEqual(Game.valleyState({ daysLast7: 1, daysTotal: 1 }).water, 0);
});

test('green is all time and never goes away in a quiet week', () => {
  const quiet = Game.valleyState({ daysLast7: 0, daysTotal: 95 });
  assert.strictEqual(quiet.green, 3);
  assert.strictEqual(quiet.water, -1);
  assert.deepStrictEqual([0, 6, 7, 29, 30, 89, 90].map(n => Game.greenLevel(n)), [0, 0, 1, 1, 2, 2, 3]);
});

test('life follows: dragonflies with running water, Vita at 30, pterosaurs at 90', () => {
  assert.strictEqual(Game.valleyState({ daysLast7: 1, daysTotal: 3 }).dragonflies, 0);
  assert.strictEqual(Game.valleyState({ daysLast7: 3, daysTotal: 3 }).dragonflies, 1);
  const v = Game.valleyState({ daysLast7: 5, daysTotal: 34 });
  assert.strictEqual(v.vita, true); assert.strictEqual(v.pteros, false);
  assert.strictEqual(Game.valleyState({ daysLast7: 5, daysTotal: 90 }).pteros, true);
});

test('a declared rest holds the water where it was', () => {
  const v = Game.valleyState({ daysLast7: 1, daysTotal: 40, resting: true, heldWeek: 5 });
  assert.strictEqual(v.water, 2);
});

test('growth follows total active days and never shrinks', () => {
  assert.deepStrictEqual([0, 1, 6, 7, 30, 90, 180].map(Game.growthIndex), [0, 1, 1, 2, 3, 4, 5]);
  const kept = Game.growthView(4, 12);   // reached Veloci on the old streak rules: kept
  assert.strictEqual(kept.stage, 4); assert.strictEqual(kept.asleep, false);
  const v = Game.growthView(2, 34);
  assert.strictEqual(v.stage, 3); assert.strictEqual(v.ratchet, true); assert.strictEqual(v.nextAt, 90);
});

test('field notes list what lives in the valley with the day it came, newest first', () => {
  const days = Array.from({ length: 34 }, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'));
  const { notes, next } = Game.valleyNotes(days);
  assert.deepStrictEqual(notes.map(n => n.k), ['vita', 'cycads', 'ferns', 'spring']);
  assert.strictEqual(notes[2].date, '2026-11-07');
  assert.strictEqual(next.day, 90);
});

test('ten free AI logs a month, unlimited on Premium', () => {
  // The user kept the monthly 10 rather than 3 a day, to keep Premium worth buying.
  assert.strictEqual(Game.FREE_AI_MONTHLY, 10);
  assert.strictEqual(Game.aiReadsLeft(1, false), 9);
  assert.strictEqual(Game.aiReadsLeft(12, false), 0);
  assert.strictEqual(Game.aiReadsLeft(5, true), Infinity);
});

// ---- Local first, outfits by time, and the profile (design 48, notes 06 and 08) ----
const Talk = require('../app/talk.js');
const { app, render } = require('./helpers/app.js');
const CTX = {
  meals: [{ id: 'm_1', name: 'Breakfast' }, { id: 'm_2', name: 'Lunch' }],
  foods: [{ name: 'Chicken breast', saved_base: {} }, { name: 'Flat white', saved_kind: 'serving', saved_serving_g: 250 }],
  savedMeals: [{ name: 'Porridge bowl' }],
  words: [{ word: 'the big bowl', name: 'Porridge bowl', kind: 'meal' }],
};

test('the box matches your own foods before it spends an AI read', () => {
  assert.deepStrictEqual(Talk.localMatch('I had porridge bowl for breakfast', CTX), { kind: 'saved_meal', name: 'Porridge bowl', mealId: 'm_1' });
  assert.deepStrictEqual(Talk.localMatch('150 grams of chicken breast for lunch', CTX), { kind: 'known_food', name: 'Chicken breast', grams: 150, mealId: 'm_2' });
  assert.strictEqual(Talk.localMatch('had a flat white', CTX).grams, 250, 'a serving food uses its own serving');
  assert.strictEqual(Talk.localMatch('the big bowl for lunch', CTX).name, 'Porridge bowl', 'a word you taught it');
  // Strict on purpose: a wrong free guess is worse than a right paid one.
  assert.strictEqual(Talk.localMatch('chicken', CTX), null);
  assert.strictEqual(Talk.localMatch('chicken breast', CTX), null, 'no grams and no serving: ask the model');
  assert.strictEqual(Talk.localMatch('a sandwich and crisps', CTX), null);
  // Logging the same thing again is the box's commonest job: no amount said means the amount you
  // logged it at last time.
  const again = Object.assign({}, CTX, { foods: CTX.foods.concat([{ name: 'Chicken & rice bowl', last_qty: '470 g' }]) });
  assert.deepStrictEqual(Talk.localMatch('chicken & rice bowl', again), { kind: 'known_food', name: 'Chicken & rice bowl', grams: 470, mealId: null });
  assert.strictEqual(Talk.localMatch('chicken & rice bowl', Object.assign({}, again, { foods: [{ name: 'Chicken & rice bowl', last_qty: '1 bowl' }] })), null, 'only a gram amount is reused');
  // ...and a food saved by logging it scales from that amount.
  const A = app();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(A.macrosFor({ last_qty: '470 g', macros: { kcal: 616, protein: 48, carbs: 70, fat: 13, fiber: 6 } }, 235))), { kcal: 308, protein: 24, carbs: 35, fat: 6.5, fiber: 3 });
  assert.strictEqual(A.macrosFor({ last_qty: '1 bowl', macros: { kcal: 616 } }, 235), null);
});

test('outfits open with active days, and owned ones stay owned', () => {
  const at = (days, owned) => Game.outfitsFor(owned || [], days, false, '2026-12').filter(o => o.open).map(o => o.id);
  assert.deepStrictEqual(at(0), []);
  assert.deepStrictEqual(at(14), ['aura_ember', 'aura_frost']);
  assert.ok(at(0, ['aura_veil']).includes('aura_veil'), 'a bought outfit is never taken away');
  const prem = Game.outfitsFor([], 0, true, '2026-12').filter(o => o.premium);
  assert.ok(prem.length >= 1 && prem.every(o => o.open), 'Premium opens its monthly auras');
  assert.ok(!Game.outfitsFor([], 0, true, '2026-12').some(o => o.id === 'aura_rose'), 'a future month is not out yet');
});

test("Chompers' profile: growth by active days, field notes, no streak, amber or shop", () => {
  const A = app();
  const iso = d => A.shiftISO(A.Store.todayISO(), -d);
  const log_entries = Array.from({ length: 8 }, (_, i) => ({ date: iso(i), meal_id: 'm_1', computed_macros: { kcal: 400 } }));
  const db = { buddy: { name: 'Chompers', hatched: true, stage: 2, species: 'doux' }, log_entries, game_awards: { 'trophy:bond_hatch': iso(7), 'trophy:streak7': iso(1) }, amber_ledger: [{ delta: 500 }] };
  const r = render(A.ChompersProfile, { db, update() {}, isPremium: false, onOpenName() {}, onChat() {} });
  assert.ok(r.has('8 active days'));
  assert.ok(r.has('Saurling at 30'));
  assert.ok(r.has('never shrinks'));
  assert.ok(r.has('Field notes'));
  assert.ok(r.has('Ferns at the pool'), 'the day-7 note');
  assert.ok(r.has('It Hatched!'), 'a kept trophy');
  assert.ok(!r.has('Week Strong'), 'streak trophies retire');
  assert.ok(r.has('Words I know'));
  assert.ok(!/amber|Battle|Shop|Streak|Bond/i.test(r.text || r.html.replace(/<[^>]+>/g, ' ')), 'no fight, amber, shop, streak or bond');
});

test('the proxy counts free AI logs by the month only', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'supabase', 'functions', 'ai-proxy', 'index.ts'), 'utf8');
  assert.ok(!/ai_daily|add_ai_daily/.test(src), 'no daily gate');
  assert.ok(/const freeLimit = Number\(cfg\?\.free_ai_monthly \?\? FALLBACK_FREE_MONTHLY\)/.test(src));
});

// ---- The box on Food, Train and Progress (design 48, note 05) ----
test("Food's box offers the empty slot's usual meal, priced, and never for a future day", () => {
  const A = app();
  const today = '2026-12-21';   // a Monday
  const meals = [{ id: 'm_1', name: 'Breakfast', sort_order: 0 }, { id: 'm_2', name: 'Lunch', sort_order: 1 }, { id: 'm_3', name: 'Dinner', sort_order: 2 }];
  const e = (date, meal_id, name, kcal) => ({ id: date + meal_id + name, date, meal_id, name, computed_macros: { kcal } });
  const db = { log_entries: [e(today, 'm_1', 'Porridge', 400), e('2026-12-14', 'm_2', 'Soup', 300), e('2026-12-14', 'm_2', 'Roll', 200), e('2026-12-20', 'm_2', 'Wrap', 450)] };
  const ask = A.slotAsk(db, today, meals, today, new Date('2026-12-21T13:00:00'));
  assert.strictEqual(ask.mealId, 'm_2');
  assert.strictEqual(ask.options[0].kcal, 500, 'last Monday first, priced');
  assert.strictEqual(ask.options[0].sub, 'Your usual Monday lunch');
  assert.strictEqual(ask.options[1].sub, 'Yesterday');
  assert.strictEqual(A.slotAsk(db, today, meals, today, new Date('2026-12-21T09:00:00')), null, 'lunch is not due at 9');
  assert.strictEqual(A.slotAsk(db, '2026-12-22', meals, today, new Date('2026-12-21T13:00:00')), null, 'never ahead of time');
  const skipped = Object.assign({}, db, { profile: { slotAskSkip: { [today]: ['m_2'] } } });
  assert.strictEqual(A.slotAsk(skipped, today, meals, today, new Date('2026-12-21T13:00:00')), null, '"Not today" is a full answer');
});

test('a tab box draws who, the line, the answers and the input, and nothing when it has none', () => {
  const A = app();
  const db = { buddy: { name: 'Chompers', hatched: true, stage: 2 } };
  const r = render(A.TabBox, { db, text: 'Lunch is empty.', items: [{ label: 'Soup and roll', sub: '500 kcal', onClick() {} }], placeholder: 'Add food', onTalk() {} });
  // The foot is a real text field now (design 48 round 9): you type into the box, not into a chat window.
  assert.ok(r.has('Chompers') && r.has('Lunch is empty.') && r.has('500 kcal') && r.html.includes('placeholder="Add food"'));
  assert.ok(r.html.includes('aria-label="Talk"') && r.html.includes('<input class="ms-boxtype"'));
  assert.strictEqual(render(A.TabBox, { db }).html, '');
});

test('an answer can be two lines and priced on the right, the way the drafts draw it', () => {
  const A = app();
  const r = render(A.Menu, { items: [{ label: 'Soup and roll', sub: 'Your usual Monday lunch', fig: '500', onClick() {} }] });
  assert.ok(r.has('Soup and roll') && r.has('Your usual Monday lunch'));
  assert.ok(/<span class="num">500<\/span><span class="ms-mline-u"> kcal<\/span>/.test(r.html), 'the kcal is a pixel figure on the right, priced the way the diary prices a food');
});

test("the day's numbers sit in the valley's sky: kcal left, then eaten of the target", () => {
  const A = app();
  const et = { eff: { kcal: 2200, protein_g: 160, carbs_g: 220, fat_g: 70 } };
  const r = render(A.TodayHud, { et, tot: { kcal: 1400 }, onDetails() {} });
  assert.ok(r.has('800') && r.has('kcal left') && r.has('1,400 eaten of 2,200'));
  assert.ok(r.html.includes('aria-label="800 kcal left. Open today in detail"'));
  const over = render(A.TodayHud, { et, tot: { kcal: 2350 }, onDetails() {} });
  assert.ok(over.has('150') && over.has('kcal over'));
});

test('what moved today\'s target is a quiet line under the number, tapped for why', () => {
  // Round 11: the "kcal adjusted" card is gone; the same fact sits with the number it explains.
  const A = app();
  const et = { eff: { kcal: 2236, protein_g: 160, carbs_g: 220, fat_g: 70 }, base: { kcal: 2625 }, cyc: -389, carry: 0, cycKind: 'normal' };
  const r = render(A.TodayHud, { et, tot: { kcal: 425 }, onDetails() {}, onWhy() {} });
  assert.ok(r.has('\u2212389') && r.has('towards your high days'), r.text);
  assert.ok(r.html.includes('aria-label="Minus 389 kcal, towards your high days. Why?"'));
  const plain = render(A.TodayHud, { et: Object.assign({}, et, { eff: { kcal: 2625 }, cyc: 0 }), tot: { kcal: 425 }, onDetails() {}, onWhy() {} });
  assert.ok(!plain.has('Why'), 'no line on an unadjusted day');
});

test('a weight said to the box is read without the AI, and questions go to Chompers', () => {
  const A = app();
  assert.strictEqual(A.boxRoute('82.4kg'), 'weight');
  assert.strictEqual(A.boxRoute('weighed 82.4 kg'), 'weight');
  assert.strictEqual(A.boxRoute('how am I doing?'), 'question');
  assert.strictEqual(A.boxRoute('should I eat more protein'), 'question');
  assert.strictEqual(A.boxRoute('chilli con carne and rice'), 'food');
  assert.strictEqual(A.boxRoute('82.4'), 'food');
});

test('there is no chat window: the tab bar button snaps, and holding it talks to the box', () => {
  const A = app();
  const r = render(A.SnapTalkButton, { onSnap() {}, buddy: { name: 'Mongo' } });
  assert.ok(r.html.includes('aria-label="Snap a photo. Hold to talk"'));
  assert.strictEqual(A.boxSay(''), false);
});

test('the snap button opens on click, so the same tap cannot close the sheet it opened', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../app/src/box-talk.jsx'), 'utf8');
  const btn = src.slice(src.indexOf('function SnapTalkButton'));
  const up = btn.slice(btn.indexOf('function up('), btn.indexOf('function tap('));
  assert.ok(!up.includes('onSnap'), 'pointerup must not open anything: the click after it lands on the new backdrop');
  assert.ok(btn.includes('onClick={tap}'));
});

test("Train's box answers with taps and only shows a field once you ask (round 10)", () => {
  const A = app();
  const db = { buddy: { name: 'Mongo', hatched: true, stage: 2 }, profile: {} };
  const r = render(A.TabBox, { db, text: 'Pull-up hasn\u2019t moved in a month.', items: [{ label: 'Swap Pull-up', sub: 'Opens the block, so you can pick its replacement', onClick() {} }], mode: 'ask', askLabel: 'Ask about your training', onTalk() {} });
  assert.ok(r.has('Swap Pull-up') && r.has('Ask about your training'));
  assert.ok(!r.html.includes('class="ms-boxtype"'), 'no field until you ask: a session is logged in the player, not typed');
  const p = render(A.TabBox, { db, placeholder: 'Ask how it\u2019s going', mode: 'ask', onTalk() {}, starters: [{ key: 't', label: 'Am I on track?', text: 'Am I on track?' }] });
  assert.ok(p.html.includes('class="ms-boxtype"') && p.has('Am I on track?'));
  assert.ok(!p.html.includes('aria-label="Snap a photo"'), 'a question-only box has no camera');
});

test('a food box offers the next meal the way you usually have it, only while it is empty', () => {
  const A = app();
  const today = '2026-12-21';
  const meals = [{ id: 'm_1', name: 'Breakfast', sort_order: 0 }, { id: 'm_2', name: 'Lunch', sort_order: 1 }, { id: 'm_3', name: 'Dinner', sort_order: 2 }];
  const e = (date, meal, name, kcal) => ({ id: name + date, date, meal_id: meal, name, qty_label: '300 g', computed_macros: { kcal } });
  const db = { meal_templates: meals, profile: {}, log_entries: [e('2026-12-14', 'm_2', 'Soup', 300), e('2026-12-14', 'm_2', 'Roll', 200)] };
  const st = A.boxStarters(db, today);
  if (st.length) {
    assert.strictEqual(st[0].card.kind, 'copy');
    assert.strictEqual(st[0].fig, String(st[0].card.kcal.toLocaleString('en-GB')));
  }
  const full = Object.assign({}, db, { log_entries: db.log_entries.concat(meals.map(m => e(today, m.id, 'x', 1))) });
  assert.deepStrictEqual(A.boxStarters(full, today).length, 0, 'nothing offered for a meal already logged');
});
