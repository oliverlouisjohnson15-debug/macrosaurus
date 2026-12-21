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
function speechCtor() { return typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null; }

/* The box's talk, as a hook: the page keeps its own line and answers while nothing is being said, and
   swaps in `view` while something is. `input` is the type, talk or snap row at the foot. */
function useBoxTalk({ db, placeholder, date }) {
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
    try {
      const w = !file && q.match(BOX_WEIGHT);
      if (w) { pushCard({ kind: 'weight', kg: +w[1] }); patch({ busy: false, reply: 'Save it as today\u2019s weigh-in?' }); return; }
      // Local first: free, instant, and the same card the model would have drawn.
      const local = !file && Talk.localMatch(q, Object.assign(toolCtx(), { words: (db.profile && db.profile.words) || [] }));
      if (local) {
        const mealWord = local.mealId ? mealName(local.mealId) : '';
        const r = await runTool(local.kind === 'saved_meal' ? 'log_saved_meal' : 'log_known_food', { name: local.name, grams: local.grams, meal: mealWord });
        if (!r.isError) { patch({ busy: false, reply: 'One of yours, so that one\u2019s free.' }); return; }
      }
      if (file || boxRoute(q) !== 'question') {
        await estimate(q, file, null);
        patch({ busy: false, reply: file ? 'Here\u2019s what I can see.' : 'Here\u2019s my read.' });
        return;
      }
      const reply = await buddyChatReply(db, [{ role: 'user', text: q }], runTool);
      patch({ busy: false, reply });
    } catch (e) {
      patch({ busy: false, err: aiErrorText(e, 'I couldn\u2019t read that just now.') });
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

  // ---- logging a card, with Undo ----
  function logged(i, label, ids) {
    patch(t => ({ cards: t.cards.map((c, j) => j === i ? Object.assign({}, c, { done: label, undoIds: ids }) : c) }));
    buddyReact('eat');
  }
  // The entries a write added are found after the fact, so this never needs App's ids: the day's
  // entries before the write, against the day's entries once the write has rendered.
  const dayIds = () => ((ctx && ctx.dbRef && ctx.dbRef.current) || db).log_entries.filter(e => e.date === day).map(e => e.id);
  function commit(i, write, label) {
    const before = new Set(dayIds());
    write();
    setTimeout(() => logged(i, label, dayIds().filter(id => !before.has(id))), 60);
  }
  function undo(i) {
    const c = talk && talk.cards[i]; if (!c) return;
    const ids = c.undoIds || [];
    if (ids.length && ctx && ctx.update) ctx.update(d => { d.log_entries = (d.log_entries || []).filter(e => ids.indexOf(e.id) < 0); });
    patch(t => ({ cards: t.cards.map((x, j) => j === i ? Object.assign({}, x, { done: null, undoIds: null }) : x) }));
  }
  const estLines = (est) => (est.items && est.items.length ? est.items : [{ name: est.name, grams: est.grams, kcal: est.kcal, protein_g: est.protein_g, carbs_g: est.carbs_g, fat_g: est.fat_g, fiber_g: est.fiber_g }])
    .filter(it => (+it.kcal) > 0);
  function logCard(i) {
    const c = talk.cards[i]; if (!c || !ctx) return;
    const mid = c.mealId;
    if (c.kind === 'estimate') {
      const items = estLines(c.est).map(it => ({ name: it.name || 'Food', grams: Math.round(+it.grams || 0), nq: E.edStamp(+it.kcal, +it.grams || 0), fiberUnknown: it.fiber_g == null,
        macros: { kcal: Math.round(+it.kcal), protein: +(+it.protein_g || 0).toFixed(1), carbs: +(+it.carbs_g || 0).toFixed(1), fat: +(+it.fat_g || 0).toFixed(1), fiber: +(+it.fiber_g || 0).toFixed(1) } }));
      const kcal = items.reduce((t, x) => t + x.macros.kcal, 0);
      commit(i, () => ctx.addEstimateItems(day, mid, items), 'Logged ' + mealName(mid).toLowerCase() + ', ' + kcal.toLocaleString('en-GB') + ' kcal');
    } else if (c.kind === 'food') {
      commit(i, () => ctx.addEntry(day, mid, { name: c.name, source: 'buddy', qtyLabel: c.grams + ' g', amount: c.grams, unit: 'g', unitNoun: 'g', macros: c.macros }),
        'Logged ' + mealName(mid).toLowerCase() + ', ' + Math.round(c.macros.kcal).toLocaleString('en-GB') + ' kcal');
    } else if (c.kind === 'meal') {
      commit(i, () => ctx.addMeal(day, mid, c.items), 'Logged ' + mealName(mid).toLowerCase() + ', ' + Math.round(c.macros.kcal).toLocaleString('en-GB') + ' kcal');
    } else if (c.kind === 'weight') {
      ctx.saveWeight && ctx.saveWeight(c.kg);
      patch(t => ({ cards: t.cards.map((x, j) => j === i ? Object.assign({}, x, { done: 'Weigh-in saved, ' + fmtWeight(c.kg, db.profile.weight_unit) }) : x) }));
      buddyReact('nod');
    }
  }
  function nextMeal(i) {
    // Tapping the meal name moves the log to the next meal of the day.
    patch(t => ({ cards: t.cards.map((c, j) => {
      if (j !== i) return c;
      const at = dayMeals.findIndex(m => m.id === c.mealId);
      return Object.assign({}, c, { mealId: dayMeals[(at + 1) % dayMeals.length].id });
    }) }));
  }

  // ---- drawing it ----
  const fig = (n) => <span className="num text-[13px] tnum shrink-0">{Math.round(n).toLocaleString('en-GB')}</span>;
  const Line = ({ title, sub, kcal }) => (<div className="ms-bline">
    <span className="min-w-0 flex-1"><span className="ms-bline-t">{title}</span>{sub && <span className="ms-bline-d">{sub}</span>}</span>
    {kcal != null && fig(kcal)}
  </div>);
  function cardView(c, i) {
    if (c.done) return (<div key={i} className="ms-bdone">
      <span className="flex items-center gap-2 min-w-0"><Icon.check width="16" /><span className="truncate">{c.done}</span></span>
      {c.undoIds && c.undoIds.length > 0 && <button onClick={() => undo(i)} className="ms-blink">Undo</button>}
    </div>);
    let lines = null, total = 0, verb = 'Log as ' + mealName(c.mealId).toLowerCase();
    if (c.kind === 'estimate') {
      const its = estLines(c.est); total = its.reduce((t, x) => t + (+x.kcal || 0), 0);
      lines = its.map((it, k) => <Line key={k} title={it.name || 'Food'} sub={[it.grams ? 'about ' + Math.round(+it.grams) + ' g' : null, it.assumption || null].filter(Boolean).join(' \u00b7 ')} kcal={+it.kcal} />);
    } else if (c.kind === 'food') {
      total = c.macros.kcal; lines = <Line title={c.name} sub={c.grams + ' g \u00b7 from your foods'} kcal={c.macros.kcal} />;
    } else if (c.kind === 'meal') {
      total = c.macros.kcal; lines = (c.items || []).map((it, k) => <Line key={k} title={it.name} sub={it.qtyLabel || null} kcal={+((it.macros || {}).kcal) || 0} />);
    } else if (c.kind === 'weight') {
      return (<div key={i}>
        <Line title={fmtWeight(c.kg, db.profile.weight_unit)} sub="Today's weigh-in" />
        <div className="ms-bacts"><button onClick={() => logCard(i)} className="ms-bbtn">Save weigh-in</button>
          <button onClick={() => patch(t => ({ cards: t.cards.filter((_, j) => j !== i) }))} className="ms-blink">Not now</button></div>
      </div>);
    }
    return (<div key={i}>
      {lines}
      <div className="ms-bacts">
        <button onClick={() => logCard(i)} className="ms-bbtn">{verb} · {Math.round(total).toLocaleString('en-GB')}</button>
        {c.kind === 'estimate' && <button onClick={() => setFixing(i)} className="ms-blink">Fix a line</button>}
        {dayMeals.length > 1 && <button onClick={() => nextMeal(i)} className="ms-blink" aria-label="Log it to a different meal">Not {mealName(c.mealId).toLowerCase()}?</button>}
      </div>
    </div>);
  }
  const fixCard = fixing != null && talk && talk.cards[fixing];
  const view = talk && (<div className="ms-btalk">
    {(talk.q || talk.pic) && <div className="ms-bsaid">
      {talk.pic && <img src={talk.pic} alt="" />}
      {talk.q && <span>{talk.q}</span>}
    </div>}
    {talk.busy && <div className="text-[15px] leading-snug" data-voice>Reading it<span className="dino-dot">.</span><span className="dino-dot">.</span><span className="dino-dot">.</span></div>}
    {talk.reply && <div data-voice data-buddy className="text-[15px] leading-snug mb-1">{talk.reply}</div>}
    {(talk.cards || []).map(cardView)}
    {talk.err && <div className="text-[13px] leading-snug mt-1" style={{ color: 'var(--danger-ink)' }}>{talk.err}</div>}
    {!talk.busy && <div className="flex justify-end -mt-2 -mb-2"><button onClick={() => { setTalk(null); setFixing(null); }} className="ms-blink">Done</button></div>}
    {fixCard && fixCard.kind === 'estimate' && <Sheet title="Fix a line" onClose={() => setFixing(null)} z={85}>
      <AiConfirm est={fixCard.est} photos={fixCard.photos || []} db={db}
        onAdd={(item) => { const i = fixing; setFixing(null); commit(i, () => ctx.addEntry(day, fixCard.mealId, item), 'Logged ' + mealName(fixCard.mealId).toLowerCase() + ', ' + Math.round(item.macros.kcal) + ' kcal'); }}
        onAddItems={(items) => { const i = fixing; setFixing(null); commit(i, () => ctx.addEstimateItems(day, fixCard.mealId, items), 'Logged ' + mealName(fixCard.mealId).toLowerCase() + ', ' + items.reduce((t, x) => t + x.macros.kcal, 0) + ' kcal'); }}
        onCancel={() => setFixing(null)} />
    </Sheet>}
  </div>);
  const input = (<form className={'ms-boxinput' + (listening ? ' on' : '')} onSubmit={(e) => { e.preventDefault(); send(draft); }}>
    <input className="ms-boxtype" value={draft} onChange={e => setDraft(e.target.value)} enterKeyHint="send"
      placeholder={listening ? 'Listening\u2026' : (placeholder || 'Type it, say it, or snap it')} aria-label={placeholder || 'Tell Chompers'} maxLength={CHAT_MAX_CHARS} />
    {draft.trim()
      ? <button type="submit" aria-label="Send"><Icon.arrow_right width="24" height="24" /></button>
      : <button type="button" onClick={toggleMic} aria-label={listening ? 'Stop listening' : 'Talk'} aria-pressed={listening}><Icon.mic width="24" height="24" /></button>}
    <button type="button" onClick={() => fileRef.current && fileRef.current.click()} aria-label="Snap a photo"><Icon.photo width="24" height="24" /></button>
    <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) send(draft, f); }} />
  </form>);
  return { active: !!talk, view, input, send };
}
/* The box's foot on its own, for a box that has nothing else to say (see TabBox). */
function BoxTalk({ db, placeholder, date, idle }) {
  const t = useBoxTalk({ db, placeholder, date });
  return (<>{t.active ? t.view : idle}{t.input}</>);
}

/* HOLD TO TALK (R6Talk). The gold button in the tab bar: a tap snaps a photo of what you are eating;
   holding it listens, shows the words as they come, and on letting go hands them to the box on
   screen. Slide off the button to cancel. */
function SnapTalkButton({ onSnap, onNoBox, buddy }) {
  const [hold, setHold] = useState(null);   // { words, cancel }
  const timer = useRef(null); const rec = useRef(null); const held = useRef(false); const words = useRef('');
  const stop = (send) => {
    clearTimeout(timer.current);
    try { rec.current && rec.current.stop(); } catch (_) {}
    const t = words.current; words.current = ''; rec.current = null;
    if (held.current && send && t.trim()) { if (!boxSay(t) && onNoBox) onNoBox(); }
    setHold(null);
  };
  function down() {
    held.current = false;
    const SR = speechCtor(); if (!SR) return;
    timer.current = setTimeout(() => {
      held.current = true;
      let r; try { r = new SR(); } catch (_) { return; }
      rec.current = r; r.lang = 'en-GB'; r.interimResults = true; r.continuous = true;
      r.onresult = (e) => { let s = ''; for (let i = 0; i < e.results.length; i++) s += e.results[i][0].transcript; words.current = s; setHold(h => h ? Object.assign({}, h, { words: s }) : h); };
      r.onerror = () => setHold(h => h ? Object.assign({}, h, { err: true }) : h);
      setHold({ words: '', cancel: false });
      try { r.start(); } catch (_) { setHold(null); }
    }, 350);
  }
  function up(e) {
    const wasHeld = held.current;
    const cancel = hold && hold.cancel;
    stop(!cancel);
    if (!wasHeld && e && e.type === 'pointerup') onSnap();
  }
  return (<>
    <button aria-label="Snap a photo. Hold to talk" className="ms-fab justify-self-center self-start flex items-center justify-center" style={{ marginTop: -14, touchAction: 'none' }}
      onPointerDown={down} onPointerUp={up} onPointerCancel={() => stop(false)}
      onPointerLeave={() => { if (hold) setHold(h => h && Object.assign({}, h, { cancel: true })); }}
      onPointerEnter={() => { if (hold) setHold(h => h && Object.assign({}, h, { cancel: false })); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSnap(); } }}
      onContextMenu={(e) => e.preventDefault()}>
      <Icon.photo width="24" height="24" />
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
