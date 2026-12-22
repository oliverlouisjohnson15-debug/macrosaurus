/* TALKING IN THE BOX (design 48, rounds 4 to 6: R4Home, R6Talk, R7Home).
   There is no chat window. What you type, say or snap goes into the box you are looking at, and the
   answer comes back in the same box: what it read, as lines you can check, each priced; then "Log as
   lunch · 565" and "Fix a line"; then a note with Undo once it counts. A question gets Chompers' answer
   as its line. One box, one thing at a time: while a talk is open it replaces the box's question.

   Your own foods, saved meals and words are matched first and cost nothing (Talk.localMatch). A photo
   or a meal it can't match is one AI log; a question is one AI log however much looking up it takes.

   The writes are App's (addEntry, addMeal, addEstimateItems, the weigh-in), handed down once through
   BoxCtx so every tab's box can log without threading them through each page. */
const BoxCtx = React.createContext(null);

/* Hold-to-talk (the gold button in the tab bar) hands its words to whichever box is on screen. If no
   box is mounted, the words wait and the first box to mount takes them. */
const BOX_BUS = { subs: [], pending: null };
function boxSay(text) {
  const t = String(text || '').trim(); if (!t) return false;
  const fn = BOX_BUS.subs[BOX_BUS.subs.length - 1];
  if (fn) { fn(t); return true; }
  BOX_BUS.pending = t; return false;
}
const BOX_QUESTION = /\?\s*$|^(how|what|why|when|should|shall|can|could|am|is|are|do|does|did|will|would|which|where|who|tell me|help|explain)\b/i;
const BOX_WEIGHT = /^(?:(?:i\s+)?(?:weigh(?:ed)?|weight(?: is)?|scale(?: says)?)\s+)?(\d{2,3}(?:\.\d{1,2})?)\s*kg$/i;
/* Where a sentence said to the box goes before anything is spent: a weight is read here, a question
   goes to Chompers, anything else is food. (Your own foods are matched before this, in send.) */
function boxRoute(q) {
  const t = String(q || '').trim();
  if (BOX_WEIGHT.test(t)) return 'weight';
  return BOX_QUESTION.test(t) ? 'question' : 'food';
}
/* The first tap a food box offers: the meal that's next, the way you usually have it, priced. Only
   for a meal that is still empty today. It opens in the box to check, never logs on its own. */
function boxStarters(db, day) {
  const meals = mealsForDay(db, day);
  const mid = suggestMealId(db, meals); const meal = meals.find(m => m.id === mid);
  if (!meal || (db.log_entries || []).some(e => e.date === day && e.meal_id === mid)) return [];
  const o = mealOptions(db, day, mid, meal.name)[0];
  if (!o) return [];
  return [{ key: 'usual', label: o.label, sub: o.sub, fig: o.kcal.toLocaleString('en-GB'),
    card: { kind: 'copy', entries: o.entries, kcal: o.kcal, mealId: mid }, reply: 'The same as ' + (o.sub === 'Yesterday' ? 'yesterday' : 'last time') + '?' }];
}
function speechCtor() { return typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null; }

/* The box's talk, as a hook: the page keeps its own line and answers while nothing is being said, and
   swaps in `view` while something is. `input` is the type, talk or snap row at the foot. */
/* `mode` is the box's job. 'log' (Home, Food) reads food first; 'ask' (Train, Progress) only answers
   questions, so a sentence typed there is never turned into food, and it has no camera. `starters`
   are the taps offered under an empty field: [{ label, fig, text | card | act }]. */
function useBoxTalk({ db, placeholder, date, mode = 'log', starters }) {
  const ask = mode === 'ask';
  const ctx = React.useContext(BoxCtx);
  const day = date || Store.todayISO();
  const [talk, setTalk] = useState(null);     // { q, pic, busy, reply, cards, err }
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [fixing, setFixing] = useState(null); // index of the card open in the full review
  const fileRef = useRef(null);
  const recRef = useRef(null);
  const dayMeals = mealsForDay(db, day);
  const mealOr = (id) => id || suggestMealId(db, dayMeals) || (dayMeals[0] && dayMeals[0].id);
  const mealName = (id) => ((dayMeals.find(m => m.id === id) || {}).name || 'your meal');
  const toolCtx = () => ({
    meals: dayMeals.map(m => ({ id: m.id, name: m.name })),
    foods: (db.foods || []).slice().sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0)),
    savedMeals: db.saved_meals || [],
  });
  const patch = (p) => setTalk(t => t ? Object.assign({}, t, typeof p === 'function' ? p(t) : p) : t);
  const pushCard = (card) => patch(t => ({ cards: (t.cards || []).concat([card]) }));

  async function estimate(description, file, mealId) {
    const files = file ? [file] : [];
    const prompt = 'Context: food or drink consumed in England.' + (files.length ? ' A photo of the food is attached.' : '')
      + ' Description: "' + (description || 'the food in the photo') + '"' + personalFoodHint(db) + personalNumbersHint(db, description || '') + cofidRefHint(description || '');
    const est = await claudeVision(files, prompt, { model: AI_MODEL, maxTokens: 3000, maxImg: 768, cacheText: AI_PROMPT });
    pushCard({ kind: 'estimate', est, mealId: mealOr(mealId), photos: file ? [{ file, url: URL.createObjectURL(file) }] : [] });
    return est;
  }
  // The same tools the old conversation ran, now drawing into the box. Nothing here writes: every
  // card waits for a tap (see app/talk.js).
  async function runTool(name, input) {
    const v = Talk.validate(name, input, toolCtx());
    if (!v.ok) return { text: v.error, isError: true };
    const p = v.plan;
    if (p.kind === 'search') {
      const r = p.results;
      if (!r.foods.length && !r.meals.length) return { text: 'Nothing saved matches that. Use estimate_meal for anything new.' };
      return { text: 'Their saved foods: ' + (r.foods.join(', ') || 'none') + '. Their saved meals: ' + (r.meals.join(', ') || 'none') + '.' };
    }
    if (p.kind === 'summary') return { text: JSON.stringify(buddyChatSnapshot(db)) };
    if (p.kind === 'open') { ctx && ctx.openScreen && ctx.openScreen(p.view); return { text: 'Opened ' + p.screen + '. Tell them it is open.' }; }
    if (p.kind === 'weight') { pushCard({ kind: 'weight', kg: p.kg }); return { text: 'Showed them ' + p.kg + 'kg to confirm. NOT saved yet.' }; }
    if (p.kind === 'known_food') {
      const food = savedCorrection(db, p.name) || (db.foods || []).find(f => f.name === p.name);
      const macros = macrosFor(food, p.grams);
      if (!macros) return { text: 'I do not have per-100g numbers for ' + p.name + ', so I cannot scale it. Use estimate_meal instead.', isError: true };
      pushCard({ kind: 'food', name: p.name, grams: p.grams, macros, mealId: mealOr(p.mealId) });
      return { text: 'Showed them ' + p.grams + 'g of ' + p.name + ', ready to confirm. NOT logged yet.' };
    }
    if (p.kind === 'saved_meal') {
      const sm = (db.saved_meals || []).find(m => m.name === p.name);
      if (!sm) return { text: 'That saved meal has gone.', isError: true };
      pushCard({ kind: 'meal', name: sm.name, items: sm.items, macros: mealTotal(sm.items), mealId: mealOr(p.mealId) });
      return { text: 'Showed them "' + sm.name + '", ready to confirm. NOT logged yet.' };
    }
    if (p.kind === 'estimate') {
      const est = await estimate(p.description, null, p.mealId);
      return { text: 'Estimated "' + (est.name || p.description) + '" at ' + Math.round(est.kcal) + ' kcal and showed it to them. NOT logged yet. Do not repeat the numbers.' };
    }
    return { text: 'Nothing to do.' };
  }

  async function send(text, file) {
    const q = String(text || '').trim().slice(0, CHAT_MAX_CHARS);
    if ((!q && !file) || (talk && talk.busy)) return;
    setDraft(''); setFixing(null);
    setTalk({ q: q || null, pic: file ? URL.createObjectURL(file) : null, busy: true, reply: null, cards: [], err: null });
    // The first-time tip has done its job once you've said something.
    if (!(db.profile && db.profile.boxTipSeen) && ctx && ctx.update) ctx.update(d => { d.profile = Object.assign({}, d.profile, { boxTipSeen: true }); });
    try {
      const w = !file && q.match(BOX_WEIGHT);
      if (w) { pushCard({ kind: 'weight', kg: +w[1] }); patch({ busy: false, reply: 'Save it as today\u2019s weigh-in?' }); return; }
      // Local first: free, instant, and the same card the model would have drawn.
      const local = !ask && !file && Talk.localMatch(q, Object.assign(toolCtx(), { words: (db.profile && db.profile.words) || [] }));
      if (local) {
        const mealWord = local.mealId ? mealName(local.mealId) : '';
        const r = await runTool(local.kind === 'saved_meal' ? 'log_saved_meal' : 'log_known_food', { name: local.name, grams: local.grams, meal: mealWord });
        if (!r.isError) { patch({ busy: false, reply: 'One of yours, so it\u2019s free.' }); return; }
      }
      if (!ask && (file || boxRoute(q) !== 'question')) {
        await estimate(q, file, null);
        patch({ busy: false, reply: (file ? 'Here\u2019s what I can see.' : 'Here\u2019s my read.') + ' Check it before it counts.' });
        return;
      }
      const reply = await buddyChatReply(db, [{ role: 'user', text: q }], runTool);
      patch({ busy: false, reply });
    } catch (e) {
      // Never a dead end: every failure says what you can do instead.
      const msg = aiErrorText(e, 'I couldn\u2019t read that just now.');
      const offline = /reach Macrosaurus|took too long/i.test(msg);
      patch({ busy: false, err: msg, errActs: [
        offline ? { label: 'Try again', onClick: () => send(q, file) } : null,
        !ask && ctx && ctx.openLog ? { label: 'Search foods instead', onClick: () => { close(); ctx.openLog(); } } : null,
      ].filter(Boolean) });
      setDraft(q);
    }
  }
  const sendRef = useRef(send); sendRef.current = send;
  // Hold-to-talk delivers here while this box is on screen.
  useEffect(() => {
    const fn = (t) => sendRef.current(t);
    BOX_BUS.subs.push(fn);
    if (BOX_BUS.pending) { const t = BOX_BUS.pending; BOX_BUS.pending = null; setTimeout(() => fn(t), 0); }
    return () => { BOX_BUS.subs = BOX_BUS.subs.filter(x => x !== fn); };
  }, []);
  useEffect(() => () => { try { recRef.current && recRef.current.stop(); } catch (_) {} }, []);

  function toggleMic() {
    const SR = speechCtor();
    if (!SR) { setTalk({ q: null, busy: false, cards: [], reply: null, err: 'This browser can\u2019t listen. Type it instead.' }); return; }
    if (listening) { try { recRef.current && recRef.current.stop(); } catch (_) {} return; }
    let r; try { r = new SR(); } catch (_) { return; }
    recRef.current = r; r.lang = 'en-GB'; r.interimResults = true; r.continuous = false;
    let heard = '';
    r.onresult = (e) => { let s = ''; for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript; heard = s; setDraft(s); };
    r.onerror = () => setListening(false);
    r.onend = () => { setListening(false); if (heard.trim()) sendRef.current(heard); };
    setListening(true); try { r.start(); } catch (_) { setListening(false); }
  }

  // ---- logging a card ----
  // Once something counts, the talk closes and the box goes back to its own question; the app's Undo
  // bar says what was logged and can take it back. The same bar every other log in the app uses.
  // The entries a write added are found after the fact, so this never needs App's ids: the day's
  // entries before the write, against the day's entries once the write has rendered.
  const dayIds = () => ((ctx && ctx.dbRef && ctx.dbRef.current) || db).log_entries.filter(e => e.date === day).map(e => e.id);
  function commit(write, label) {
    const before = new Set(dayIds());
    write();
    buddyReact('eat');
    close();
    setTimeout(() => {
      const ids = dayIds().filter(id => !before.has(id));
      if (ctx && ctx.showToast) ctx.showToast(label + '.', ids.length ? 'Undo' : undefined,
        ids.length ? () => ctx.update(d => { d.log_entries = (d.log_entries || []).filter(e => ids.indexOf(e.id) < 0); }) : undefined);
    }, 60);
  }
  const estLines = (est) => (est.items && est.items.length ? est.items : [{ name: est.name, grams: est.grams, kcal: est.kcal, protein_g: est.protein_g, carbs_g: est.carbs_g, fat_g: est.fat_g, fiber_g: est.fiber_g }])
    .filter(it => (+it.kcal) > 0);
  const kc = (n) => Math.round(+n || 0).toLocaleString('en-GB');
  function logCard(i) {
    const c = talk.cards[i]; if (!c || !ctx) return;
    const mid = c.mealId;
    const said = 'Added to ' + mealName(mid).toLowerCase() + ', ';
    if (c.kind === 'estimate') {
      const items = estLines(c.est).map(it => ({ name: it.name || 'Food', grams: Math.round(+it.grams || 0), nq: E.edStamp(+it.kcal, +it.grams || 0), fiberUnknown: it.fiber_g == null,
        macros: { kcal: Math.round(+it.kcal), protein: +(+it.protein_g || 0).toFixed(1), carbs: +(+it.carbs_g || 0).toFixed(1), fat: +(+it.fat_g || 0).toFixed(1), fiber: +(+it.fiber_g || 0).toFixed(1) } }));
      commit(() => ctx.addEstimateItems(day, mid, items), said + kc(items.reduce((t, x) => t + x.macros.kcal, 0)) + ' kcal');
    } else if (c.kind === 'food') {
      commit(() => ctx.addEntry(day, mid, { name: c.name, source: 'buddy', qtyLabel: c.grams + ' g', amount: c.grams, unit: 'g', unitNoun: 'g', macros: c.macros }), said + kc(c.macros.kcal) + ' kcal');
    } else if (c.kind === 'meal') {
      commit(() => ctx.addMeal(day, mid, c.items), said + kc(c.macros.kcal) + ' kcal');
    } else if (c.kind === 'copy') {
      commit(() => ctx.update(d => { d.log_entries = d.log_entries || []; c.entries.forEach(e => d.log_entries.push(E.copyableEntry(e, { id: Store.uid(), date: day, meal_id: mid, sort_order: d.log_entries.length }))); }),
        said + kc(c.kcal) + ' kcal');
    } else if (c.kind === 'weight') {
      ctx.saveWeight && ctx.saveWeight(c.kg);   // it says so in the Undo bar's place
      buddyReact('nod'); close();
    }
  }
  const setMeal = (i, id) => patch(t => ({ cards: t.cards.map((c, j) => j === i ? Object.assign({}, c, { mealId: id }) : c) }));
  function close() { setTalk(null); setFixing(null); }

  // ---- drawing it ----
  // Every line is the app's own Row, priced the way the diary prices a food: a pixel figure and "kcal".
  const fig = (n) => kc(n);
  function cardView(c, i) {
    if (c.kind === 'weight') return (<div key={i}>
      <div className="ms-rows ms-btalk-rows"><Row icon={<Icon.scale width="24" />} title={fmtWeight(c.kg, db.profile.weight_unit)} sub="Today's weigh-in" /></div>
      <SheetBtn onClick={() => logCard(i)} className="mt-3">Save weigh-in</SheetBtn>
    </div>);
    let rows = null, total = 0;
    if (c.kind === 'estimate') {
      const its = estLines(c.est); total = its.reduce((t, x) => t + (+x.kcal || 0), 0);
      rows = its.map((it, k) => <Row key={k} title={it.name || 'Food'} sub={[it.grams ? 'about ' + Math.round(+it.grams) + ' g' : null, it.assumption || null].filter(Boolean).join(' \u00b7 ') || null} fig={fig(it.kcal)} unit="kcal" />);
    } else if (c.kind === 'food') {
      total = c.macros.kcal; rows = <Row title={c.name} sub={c.grams + ' g \u00b7 one of your foods'} fig={fig(c.macros.kcal)} unit="kcal" />;
    } else if (c.kind === 'copy') {
      total = c.kcal; rows = c.entries.map((e, k) => <Row key={k} title={e.name} sub={e.qty_label || null} fig={fig((e.computed_macros || {}).kcal)} unit="kcal" />);
    } else if (c.kind === 'meal') {
      total = c.macros.kcal; rows = (c.items || []).map((it, k) => <Row key={k} title={it.name} sub={it.qtyLabel || null} fig={fig((it.macros || {}).kcal)} unit="kcal" />);
    }
    return (<div key={i}>
      <div className="ms-rows ms-btalk-rows">{rows}</div>
      {dayMeals.length > 1 && <div className="mt-3"><Seg value={c.mealId} onChange={(id) => setMeal(i, id)}
        options={dayMeals.slice(0, 4).map(m => ({ v: m.id, l: m.name }))} /></div>}
      <SheetBtn onClick={() => logCard(i)} className="mt-3">{'Add to ' + mealName(c.mealId).toLowerCase() + ' \u00b7 ' + kc(total) + ' kcal'}</SheetBtn>
      {c.kind === 'estimate' && <button onClick={() => setFixing(i)} className="hit w-full text-[14px] mt-1" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>Change amounts or foods</button>}
    </div>);
  }
  const fixCard = fixing != null && talk && talk.cards[fixing];
  const said = talk && (talk.q || talk.pic) && (<div className="ms-bsaid">
    {talk.pic && <img src={talk.pic} alt="Your photo" />}
    {talk.q && <span className="min-w-0"><span className="sr-only">You said: </span>{'\u201c' + talk.q + '\u201d'}</span>}
  </div>);
  const loggable = (talk && talk.cards || []).some(c => c.kind !== 'weight');
  const step = !talk ? 0 : talk.busy ? 1 : loggable ? 2 : 0;
  const view = talk && (<div className="ms-btalk" aria-live="polite">
    {said}
    {step > 0 && <ol className="ms-bsteps" aria-label={'Step ' + step + ' of 3'}>
      {['Read', 'Check', 'Add'].map((l, k) => <li key={l} className={k + 1 === step ? 'on' : k + 1 < step ? 'done' : ''}>{k + 1 < step && <Icon.check width="12" />}{l}</li>)}
    </ol>}
    {talk.busy && <div className="text-[15px] leading-snug" data-voice>Reading it<span className="dino-dot">.</span><span className="dino-dot">.</span><span className="dino-dot">.</span></div>}
    {talk.reply && <div data-voice data-buddy className="text-[15px] leading-snug">{talk.reply}</div>}
    {(talk.cards || []).map(cardView)}
    {loggable && <div className="text-[13px] text-center" style={{ color: 'var(--muted)' }}>Nothing's added until you tap the gold button.</div>}
    {talk.err && <div className="text-[14px] leading-snug" style={{ color: 'var(--danger-ink)' }}>{talk.err}</div>}
    {talk.err && talk.errActs && talk.errActs.length > 0 && <div className="flex flex-col gap-2">
      {talk.errActs.map((x, k) => <SheetBtn key={x.label} tone={k === 0 ? 'accent' : 'ghost'} onClick={x.onClick}>{x.label}</SheetBtn>)}
    </div>}
    {fixCard && fixCard.kind === 'estimate' && <Sheet title="Change amounts or foods" onClose={() => setFixing(null)} z={85}>
      <AiConfirm est={fixCard.est} photos={fixCard.photos || []} db={db}
        onAdd={(item) => commit(() => ctx.addEntry(day, fixCard.mealId, item), 'Added to ' + mealName(fixCard.mealId).toLowerCase() + ', ' + kc(item.macros.kcal) + ' kcal')}
        onAddItems={(items) => commit(() => ctx.addEstimateItems(day, fixCard.mealId, items), 'Added to ' + mealName(fixCard.mealId).toLowerCase() + ', ' + kc(items.reduce((t, x) => t + x.macros.kcal, 0)) + ' kcal')}
        onCancel={() => setFixing(null)} />
    </Sheet>}
  </div>);
  const input = (<form className={'ms-boxinput' + (listening ? ' on' : '')} onSubmit={(e) => { e.preventDefault(); send(draft); }}>
    <input className="ms-boxtype" value={draft} onChange={e => setDraft(e.target.value)} enterKeyHint="send"
      placeholder={listening ? 'Listening\u2026' : (placeholder || 'Type it, say it, or snap it')} aria-label={placeholder || 'Tell Chompers'} maxLength={CHAT_MAX_CHARS} />
    {draft.trim()
      ? <button type="submit" aria-label="Send"><Icon.arrow_right width="24" height="24" /></button>
      : <button type="button" onClick={toggleMic} aria-label={listening ? 'Stop listening' : 'Talk'} aria-pressed={listening}><Icon.mic width="24" height="24" /></button>}
    {!ask && <button type="button" onClick={() => fileRef.current && fileRef.current.click()} aria-label="Snap a photo"><Icon.cam width="24" height="24" /></button>}
    {!ask && <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) send(draft, f); }} />}
  </form>);
  // Hand-holding under an empty field: the likely taps, then (once) how talking to the box works.
  const startTap = (st) => {
    if (st.act) return st.act();
    if (st.card) { setFixing(null); setTalk({ q: null, pic: null, busy: false, reply: st.reply || null, cards: [st.card], err: null }); return; }
    if (st.text) send(st.text);
  };
  const startList = (starters || []).filter(Boolean);
  const showStarters = !talk && !draft.trim() && !listening && startList.length > 0;
  // Round 11: no tip paragraph under the field. The placeholder says what to type, and the starters
  // (when there are any) show it by example.
  const help = showStarters && (<div className="ms-bhelp">
    {showStarters && <div className="ms-starts">{startList.map(st => (
      <button key={st.key || st.label} type="button" onClick={() => startTap(st)} className="ms-start">
        <span className="min-w-0"><span className="ms-start-t">{st.label}</span>{st.sub && <span className="ms-start-d">{st.sub}</span>}</span>
        {st.fig != null && <span className="ms-mline-v"><span className="num">{st.fig}</span><span className="ms-mline-u"> kcal</span></span>}
      </button>))}</div>}
  </div>);
  return { active: !!talk, view, input: <>{input}{help}</>, send, close: talk && !talk.busy ? close : null };
}
/* The box's foot on its own, for a box that has nothing else to say (see TabBox). */
function BoxTalk({ db, placeholder, date, idle }) {
  const t = useBoxTalk({ db, placeholder, date });
  return (<>{t.active ? t.view : idle}{t.input}</>);
}

/* HOLD TO TALK (R6Talk). The gold button in the tab bar: a tap opens the smart camera; holding it
   listens, shows the words as they come, and on letting go hands them to the box on screen. Letting go
   having said nothing opens the camera too, so a slow press is never a dead one. Slide off to cancel. */
function SnapTalkButton({ onSnap, onNoBox, buddy }) {
  const [hold, setHold] = useState(null);   // { words, cancel }
  const timer = useRef(null); const rec = useRef(null); const held = useRef(false); const heldEnd = useRef(0); const late = useRef(null); const off = useRef(false); const words = useRef('');
  const stop = (send) => {
    clearTimeout(timer.current);
    try { rec.current && rec.current.stop(); } catch (_) {}
    const t = words.current; words.current = ''; rec.current = null;
    if (held.current && send && t.trim()) { if (!boxSay(t) && onNoBox) onNoBox(); }
    setHold(null);
  };
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(late.current); }, []);
  function down(e) {
    held.current = false; off.current = false; clearTimeout(late.current);
    // Captured, so letting go anywhere on the screen still ends the hold.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {}
    const SR = speechCtor(); if (!SR) return;
    timer.current = setTimeout(() => {
      held.current = true;
      let r; try { r = new SR(); } catch (_) { return; }
      rec.current = r; r.lang = 'en-GB'; r.interimResults = true; r.continuous = true;
      r.onresult = (e) => { let s = ''; for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript; words.current = s; setHold(h => h ? Object.assign({}, h, { words: s }) : h); };
      r.onerror = () => setHold(h => h ? Object.assign({}, h, { err: true }) : h);
      setHold({ words: '', cancel: off.current });
      try { r.start(); } catch (_) { setHold(null); }
    }, 350);
  }
  function up() {
    const quiet = held.current && !off.current && !words.current.trim();
    if (held.current && !quiet) heldEnd.current = Date.now();
    stop(!off.current);
    // A long press may or may not be followed by a click, so wait for one before opening without it.
    if (quiet) late.current = setTimeout(onSnap, 350);
  }
  // A captured pointer never "leaves", so sliding off is read from where the finger is.
  function move(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const out = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (out === off.current) return;
    off.current = out;
    setHold(h => h && Object.assign({}, h, { cancel: out }));
  }
  // Snap on click, never on pointerup: on a touch screen the click comes after pointerup and lands on
  // whatever is there by then, so a sheet opened on pointerup was shut by its own backdrop.
  function tap(e) {
    clearTimeout(late.current);
    if (e.detail && off.current) return; // slid off before letting go
    if (Date.now() - heldEnd.current < 500) return; // the click that ends a hold
    onSnap();
  }
  return (<>
    <button aria-label="Snap food, a label or a barcode. Hold to talk" className="ms-fab justify-self-center self-start flex items-center justify-center" style={{ marginTop: -14, touchAction: 'none' }}
      onPointerDown={down} onPointerUp={up} onPointerCancel={() => stop(false)}
      onPointerMove={move} onClick={tap}
      onContextMenu={(e) => e.preventDefault()}>
      <Icon.cam width="24" height="24" />
    </button>
    {hold && <div className="ms-listen" role="status" aria-live="polite">
      <div className="ms-dbox">
        <div className="flex items-center gap-2 mb-1">
          {buddy && <span style={{ lineHeight: 0 }} aria-hidden="true"><BuddyAvatar buddy={buddy} px={1.1} /></span>}
          <span className="num text-[13px]" style={{ color: 'var(--link)' }}>{((buddy && buddy.name) || 'Chompers') + ' is listening'}</span>
        </div>
        <div className="ms-levels" aria-hidden="true">{[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => <span key={k} style={{ animationDelay: (k * 70) + 'ms' }} />)}</div>
        <div className="text-[17px] leading-snug mt-2" style={{ fontWeight: 600, minHeight: 24 }}>{hold.err ? 'I didn\u2019t catch that.' : hold.words || 'Say what you ate\u2026'}</div>
        <div className="flex justify-between text-[13px] mt-3 pt-2" style={{ borderTop: '1px solid var(--hairline)', color: 'var(--muted)' }}>
          <span>{hold.cancel ? 'Let go to cancel' : 'Let go to send'}</span><span>Slide off to cancel</span>
        </div>
      </div>
    </div>}
  </>);
}
