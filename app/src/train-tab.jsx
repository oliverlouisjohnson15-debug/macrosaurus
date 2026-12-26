/* ---- train tab ----------------------------------------------------------------------
 * the Train tab itself: the router, the home screen and the week in front of you
 *
 * Part of the Train module, which was one 6,200-line file. The sources have no imports:
 * build.mjs concatenates them in the order given by app/src/manifest.json and hands the lot
 * to Babel, so everything here shares one scope with the rest of the app. Function
 * declarations hoist across the whole bundle, which is why these files can call each other
 * freely; module-level `const` does not, so anything declared with one has to appear before
 * the code that reads it AT MODULE SCOPE. Nothing here does, but that is the rule.
 * ------------------------------------------------------------------------------------- */
// ---- the tab ----------------------------------------------------------------------------------
function TrainTab({ db, update, showToast, isPremium, onUpgrade, onFocusMode, onTalk }) {
  // Which screen you are on is component state, and this component is unmounted every time you look
  // at another tab - `{view === 'train' && <TrainTab/>}` in app.jsx - and again on every reload. A
  // live session is the one screen in the app that owns the phone for an hour, and it was the one
  // screen that could not survive a glance at your macros. It opens on whatever session is still
  // open, if one is; leaving the player clears that, so this only ever reopens a session you did not
  // choose to leave.
  const [screen, setScreen] = useState(() => openScreen(db) || { name: 'home' });
  const [pendingStart, setPendingStart] = useState(null);  // waiting on "which gym are you at?"
  const t = tdb(db);
  const block = activeBlock(db);
  const go = (name, props) => setScreen(Object.assign({ name: name }, props || {}));

  /* Written while the player is open, and NOT cleared merely because you left it.
   *
   * Leaving used to delete this, which is why a live session felt like a room with the door locked:
   * the one control that reached Train home also threw away the only record that you were mid
   * session, so stepping out to check a macro and abandoning the workout were the same act. Now the
   * record outlives the screen. `stepOut` marks it, `closeSession` clears it, and nothing else
   * touches it. Kept out of render: it is a store write. */
  useEffect(() => {
    if (screen.name === 'player') {
      const want = { sessionId: screen.sessionId || null, blockId: screen.blockId || null,
        logId: screen.logId || null, freeform: !!screen.freeform, atISO: Store.todayISO() };
      const have = tdb(db).open;
      if (have && !have.steppedOut && have.sessionId === want.sessionId && have.blockId === want.blockId
        && have.logId === want.logId && have.freeform === want.freeform && have.atISO === want.atISO) return;
      // Re-entering clears the mark as well as writing the pointer: you are back in it.
      trainUpdate(update, (tr) => { tr.open = want; });
      return;
    }
    /* Not in the player. A VALID record is left exactly where it is - carrying it out here is the
       whole point of the change. A DEAD one is swept: yesterday's, or a pointer at a block or
       session that has been deleted underneath it. That sweep used to happen by accident, because
       leaving deleted the record either way; now it has to be asked for, or a pointer at something
       that no longer exists would sit in the store forever offering to resume it. */
    if (tdb(db).open && !openRecord(db)) trainUpdate(update, (tr) => { delete tr.open; });
  }, [screen.name, screen.sessionId, screen.blockId, screen.logId, screen.freeform]);

  /* Out of the player, session intact. The record stays so the tab can offer it back, and is marked
     so the router stops pulling you into it - see `openScreen` in train-core.jsx. */
  function stepOut(to) {
    trainUpdate(update, (tr) => { if (tr.open) tr.open = Object.assign({}, tr.open, { steppedOut: true }); });
    go(to || 'home');
  }
  // Done with it - finished, signed off, or it turned out to have nothing in it. This is the only
  // thing that throws the record away.
  function closeSession(to) {
    trainUpdate(update, (tr) => { delete tr.open; });
    go(to || 'home');
  }

  // Starting a session is the single most common action, so it is one call from anywhere. If more
  // than one gym is saved we ask which one first, because that is the whole point of saving two.
  function startSession(session, blk, opts) {
    const extra = opts && opts.short ? { short: true } : opts && opts.lift ? { lift: opts.lift } : null;
    const gyms = gymsOf(db);
    if (gyms.length > 1) {
      setPendingStart(Object.assign({ sessionId: session ? session.id : null, blockId: blk ? blk.id : null }, extra));
      return;
    }
    go('player', Object.assign({ sessionId: session ? session.id : null, blockId: blk ? blk.id : null }, extra));
  }
  // A session that is not in the plan: a class, a holiday gym, ten minutes of arms on the way past.
  // It goes through the same gym question as a planned one, because standing somewhere with no
  // barbell matters just as much when nobody wrote the session down.
  function startFreeform() {
    if (gymsOf(db).length > 1) { setPendingStart({ sessionId: null, blockId: null, freeform: true }); return; }
    go('player', { freeform: true });
  }
  /* A programme, started. The block is built exactly as the builder would build it, saved as the
     running one (whatever was running retires, as saving a new block always has done), and then the
     one question the plan cannot answer: which days. */
  function startBlock(blk) {
    if (!blk) return;
    const gym = currentGym(db);
    if (gym && !blk.gymId) blk.gymId = gym.id;
    // What was running, so a switch made by mistake is one tap to put right.
    const was = block && !Training.blockProgress(block, Store.todayISO()).done ? block : null;
    trainUpdate(update, (tr) => {
      tr.blocks.forEach(b => { if (!b.archived) b.archived = true; });
      tr.blocks.push(blk);
    });
    if (was && showToast) showToast('Switched to ' + blk.name + '.', 'Undo', () => {
      trainUpdate(update, (tr, d) => {
        const mine = tr.blocks.filter(b => b.id === blk.id)[0];
        // Once something is logged on the new one it is history, so it is set aside rather than removed.
        if (tr.logs.some(l => l && l.blockId === blk.id)) { if (mine) mine.archived = true; }
        else { tr.blocks = tr.blocks.filter(b => b.id !== blk.id); tombstone(d, [blk.id]); }
        const old = tr.blocks.filter(b => b.id === was.id)[0];
        if (old) old.archived = false;
      });
      go('home');
    });
    afterStart(blk);
  }
  /* One you have run before, from the top. A programme we still ship starts fresh from its own page;
     anything else (an import, a community plan, one we no longer list) is copied from the saved block,
     with new session ids so the old run's log is never mistaken for this one's. */
  function runAgain(blk) {
    if (!blk) return;
    startBlock(Training.applyRerun(blk, [], { name: blk.name, custom: t.custom, startISO: Store.todayISO() }));
  }
  // The questions a new programme still has, in order: the kit its general lines leave open, then
  // the days. A programme with no slots goes straight to the days, as it always has.
  function afterStart(blk) {
    // Any programme with kit lines shows them, picked or not: a re-run arrives with last time's
    // picks filled in, to keep with one tap or change.
    if (blk && Training.blockSlots(blk).length) go('kit', { blockId: blk.id, fresh: true });
    else go('schedule', { blockId: blk.id, fresh: true });
  }
  function startProgramme(key, startISO, opts) {
    startBlock(Training.programmeBlock(key, { additions: !!(opts && opts.additions), custom: t.custom, startISO: startISO, kit: t.prefs.kit, gym: currentGym(db) }));
  }
  // On the shelf, not running: competes with nothing until it is started from Saved programmes.
  function saveBlockForLater(blk) {
    if (!blk) return;
    trainUpdate(update, (tr) => { tr.blocks.push(Object.assign({}, blk, { startISO: null })); });
    showToast && showToast('Saved to your programmes. Start it whenever you like.');
    go('blocks', { from: 'home' });
  }
  const customiseProgramme = (key, from) => go('builder', { from: from || 'home', draft: Training.programmeBlock(key, { custom: t.custom, startISO: Store.todayISO(), kit: t.prefs.kit, gym: currentGym(db) }) });

  // Looking is not starting. A tap on a day opens the plan; the button on that screen begins it.
  function previewSession(session, blk) {
    go('preview', { sessionId: session ? session.id : null, blockId: blk ? blk.id : null });
  }

  // Every Train screen sits in the app's standard page shell, the same one Today, Food and Progress
  // use: centred, 20px gutters, room at the bottom for the tab bar. Without it these screens ran
  // edge to edge while every other tab was inset, which is the kind of inconsistency you feel before
  // you can name it. The session player gets a tighter bottom pad because it hides the tab bar.
  //
  // The gym question rides along with EVERY screen, not just home. It used to be rendered beside the
  // home screen alone, and `startSession` is called from the preview and from the builder as well:
  // on an account with two gyms saved, tapping "Start" or "Carry on with it" set the pending start
  // and then rendered nothing at all, because the only thing that draws the picker had already been
  // returned past. The button that begins a session did nothing, on the two screens most people
  // begin one from.
  const page = (node, focused) => (
    <div>
      <div className={'max-w-md lg:max-w-2xl mx-auto px-5 pt-6 ' + (focused ? 'pb-6' : 'pb-36 lg:pb-12')}>{node}</div>
      {pendingStart && (
        <GymPicker db={db} update={update} onClose={() => setPendingStart(null)}
          onPicked={() => { const p = pendingStart; setPendingStart(null); go('player', p); }} />
      )}
    </div>
  );

  if (screen.name === 'player') {
    return page(<SessionPlayer db={db} update={update} showToast={showToast} onFocusMode={onFocusMode}
      sessionId={screen.sessionId} blockId={screen.blockId} freeform={screen.freeform} openLogId={screen.logId} short={screen.short} lift={screen.lift}
      gym={currentGym(db)}
      onExit={() => stepOut(screen.from || 'home')}
      onFinish={() => closeSession(screen.from || 'home')} />, true);
  }
  if (screen.name === 'preview') {
    const blk = screen.blockId ? t.blocks.filter(b => b.id === screen.blockId)[0] : null;
    const sess = blk ? (blk.sessions || []).filter(s => s.id === screen.sessionId)[0] : null;
    if (!sess) return page(<TrainHome db={db} update={update} showToast={showToast} isPremium={isPremium} onUpgrade={onUpgrade} onTalk={onTalk}
      block={block} onOpen={previewSession} onResume={startSession} onFreeform={startFreeform} go={go}
    onStartProgramme={startProgramme} onCustomiseProgramme={customiseProgramme} />);
    return page(<SessionPreview db={db} update={update} showToast={showToast} session={sess} block={blk}
      onBack={() => go('home')} onStart={() => startSession(sess, blk)} />);
  }
  if (screen.name === 'builder') {
    return page(<BlockBuilder db={db} update={update} showToast={showToast} isPremium={isPremium} onUpgrade={onUpgrade}
      blockId={screen.blockId} draft={screen.draft} onBack={() => go(screen.from || 'home')}
      onSchedule={(id) => { const b = (tdb(db).blocks || []).filter(x => x.id === id)[0]; if (b) afterStart(b); else go('schedule', { blockId: id, fresh: true }); }}
      onStart={screen.blockId ? startSession : null} />);
  }
  // The programme gallery as a page of its own, for the routes that arrive from somewhere other than
  // the tab's home: Blocks, and Your blocks.
  if (screen.name === 'programmes') {
    return page(<ProgrammesScreen db={db} block={block} go={go} onBack={() => go(screen.from || 'home')}
      onStart={startProgramme} onCustomise={(key) => customiseProgramme(key, screen.from)} onRunAgain={runAgain} initial={screen.open || null}
      onCommunity={(pub) => go('library', { pub: pub })} onCommunityAll={() => go('library')} />);
  }
  if (screen.name === 'rerun') {
    return page(<RerunScreen db={db} update={update} showToast={showToast} blockId={screen.blockId}
      onBack={() => go('review', { blockId: screen.blockId })}
      onDraft={(draft) => go('builder', { draft })} />);
  }
  if (screen.name === 'blocks') {
    return page(<BlockList db={db} update={update} showToast={showToast}
      onBack={() => go('block')} onOpen={(blockId) => go('builder', { blockId, from: 'blocks' })} onNew={() => go('programmes', { from: 'blocks' })}
      onCoverage={(blockId) => go('coverage', { blockId, from: 'blocks' })}
      onReview={(blockId) => go('review', { blockId, from: 'blocks' })}
      onRunAgain={(blk) => { const e = entryOfBlock(blk); if (e) go('programmes', { from: 'blocks', open: e }); else runAgain(blk); }}
      onStart={(blk) => {
        // Begin a block that was saved and never started. Whatever else was running steps aside, the
        // same way saving a brand-new one has always worked.
        trainUpdate(update, (tr) => {
          tr.blocks.forEach(b => { if (b.id !== blk.id && !b.archived) b.archived = true; });
          const i = tr.blocks.findIndex(b => b.id === blk.id);
          if (i >= 0) { tr.blocks[i] = Object.assign({}, tr.blocks[i], { archived: false, startISO: Store.todayISO() }); }
        });
        showToast && showToast('Started. First session is ready.');
        go('home');
      }} />);
  }
  if (screen.name === 'library') {
    return page(<BlockLibrary db={db} update={update} showToast={showToast} isPremium={isPremium} onUpgrade={onUpgrade}
      initialPub={screen.pub || null} onBack={() => go(screen.pub ? 'home' : 'block')}
      onStartBlock={startBlock} onSaveBlock={saveBlockForLater} onAdopt={(block) => go('builder', { draft: block })} />);
  }
  if (screen.name === 'coverage') {
    return page(<CoverageScreen db={db} update={update} isPremium={isPremium} onUpgrade={onUpgrade}
      blockId={screen.blockId} onBack={() => go(screen.from || 'home')} />);
  }
  if (screen.name === 'review') {
    return page(<BlockReviewScreen db={db} update={update} showToast={showToast} isPremium={isPremium} onUpgrade={onUpgrade}
      blockId={screen.blockId} onBack={() => go(screen.from || 'home')}
      onRerun={(blockId) => go('rerun', { blockId })}
      onProgrammes={() => go('programmes', { from: 'home' })}
      onNext={(draft) => go('builder', { draft })} />);
  }
  if (screen.name === 'history') {
    return page(<TrainHistory db={db} update={update} onBack={() => go('home')} onTab={(v) => go(v === 'lifts' ? 'progress' : 'history')} onOpenExercise={(id) => go('exercise', { exerciseId: id })}
      onImport={() => go('import')}
      onOpenSession={(log) => go('player', { logId: log.id, sessionId: log.sessionId || null, blockId: log.blockId || null, from: 'history' })} />);
  }
  if (screen.name === 'import') {
    return page(<HistoryImport db={db} update={update} showToast={showToast} onBack={() => go('block')} onDone={() => go('history')} />);
  }
  if (screen.name === 'exercise') {
    return page(<ExerciseDetail db={db} update={update} showToast={showToast} exerciseId={screen.exerciseId} onBack={() => go('progress')}
      onMerged={(id) => go('exercise', { exerciseId: id })} />);
  }
  if (screen.name === 'settings') {
    return page(<TrainSettings db={db} update={update} showToast={showToast} onBack={() => go('block')} onHowItWorks={() => go('how')} />);
  }
  if (screen.name === 'schedule') {
    const blk = screen.blockId ? t.blocks.filter(b => b.id === screen.blockId)[0] : block;
    // A new programme with kit lines shows Your kit before its days, whichever screen started it:
    // the builder hands over a block id before this render has the block in hand, so the router
    // decides here rather than trusting every caller to.
    if (blk && screen.fresh && !screen.kitSeen && Training.blockSlots(blk).length) {
      return page(<KitStep db={db} update={update} showToast={showToast} block={blk} fresh
        onBack={() => go('home')} onNext={() => go('schedule', { blockId: blk.id, fresh: true, kitSeen: true })} />);
    }
    if (!blk) return page(<TrainHome db={db} update={update} showToast={showToast} isPremium={isPremium} onUpgrade={onUpgrade} onTalk={onTalk}
      block={block} onOpen={previewSession} onResume={startSession} onFreeform={startFreeform} go={go}
    onStartProgramme={startProgramme} onCustomiseProgramme={customiseProgramme} />);
    return page(<ScheduleDays db={db} update={update} showToast={showToast}
      block={blk} fresh={!!screen.fresh} onBack={() => go(screen.fresh ? 'home' : 'block')} />);
  }
  if (screen.name === 'kit') {
    const blk = screen.blockId ? t.blocks.filter(b => b.id === screen.blockId)[0] : block;
    if (blk) return page(<KitStep db={db} update={update} showToast={showToast} block={blk} fresh={!!screen.fresh}
      onBack={() => go(screen.fresh ? 'home' : 'block')} onNext={() => go('schedule', { blockId: blk.id, fresh: true, kitSeen: true })} />);
  }
  if (screen.name === 'how') {
    return page(<HowItWorks onBack={() => go('block')} />);
  }
  if (screen.name === 'block') {
    return page(<BlockPlace db={db} block={block} go={go} />);
  }
  if (screen.name === 'progress') {
    return page(<TrainProgress db={db} update={update} showToast={showToast} onBack={() => go('home')} go={go} onTab={(v) => go(v === 'lifts' ? 'progress' : 'history')}
      onOpenExercise={(id) => go('exercise', { exerciseId: id })} />);
  }
  // The character sheet is no longer a Train destination. It answered nothing anyone opens this tab
  // to ask, and reaching it meant a menu inside a menu inside a menu. `StatSheet` itself is left
  // standing for the Play side, which is where a character sheet belongs.
  return page(<TrainHome db={db} update={update} showToast={showToast} isPremium={isPremium} onUpgrade={onUpgrade} onTalk={onTalk}
    block={block} onOpen={previewSession} onResume={startSession} onFreeform={startFreeform} go={go}
    onStartProgramme={startProgramme} onCustomiseProgramme={customiseProgramme} />);
}

// ---- home -------------------------------------------------------------------------------------
/* ---- the programmes -----------------------------------------------------------------------------
 * Training is built around the written programmes the app ships, the way Cook is built around the
 * recipe library: a grid of cards you can filter, a tap to see the whole week, and one button to run
 * it. There is no questionnaire in front of them any more - the plans are the product, and somebody
 * who just wants a good plan on a Monday morning should be one look and one tap from starting one.
 *
 * Starting one opens the builder on it, which is where the either/or lines get a default, days get
 * moved and the block is saved - the same screen every block lands on, so nothing here is a second
 * way to save a block that could drift from the first. */

// Two letters for a day's kind, for the week strip on a card. Read off the template's own `kind`, so
// a new programme needs nothing added here unless it invents a kind of day.
const DAY_KIND_SHORT = { full: 'FB', upper: 'UP', lower: 'LO', legs: 'LG', push: 'PU', pull: 'PL', arms: 'AR' };
const WEEK_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// The filters, like the recipe hub's pills: few enough that the row wraps rather than scrolls.
function programmeFilters(list) {
  const out = [['all', 'All']];
  const days = [...new Set(list.map(p => p.daysPerWeek))].sort((a, b) => a - b);
  if (days.length > 1) days.forEach(d => out.push(['d' + d, d + ' days']));
  if (list.some(p => /machine/i.test(p.setting))) out.push(['machines', 'Machines']);
  if (list.some(p => /home/i.test(p.setting))) out.push(['home', 'Home gym']);
  return out;
}
function programmeMatches(p, pick) {
  if (pick === 'all') return true;
  if (pick === 'machines') return /machine/i.test(p.setting);
  if (pick === 'home') return /home/i.test(p.setting);
  if (pick[0] === 'd') return p.daysPerWeek === +pick.slice(1);
  return true;
}

// A programme drawn as its week: seven days, each training day the session itself (a column a lift, a
// block a set). The same picture as the block map on Train, so a plan looks like what running it will.
function WeekGlyphs({ days, letters }) {
  return (
    <div className="grid items-center" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', justifyItems: 'center' }} aria-hidden="true">
      {letters && WEEK_LETTERS.map((l, i) => <span key={i} className="text-[12px]" style={{ color: 'var(--muted)' }}>{l}</span>)}
      {WEEK_LETTERS.map((l, i) => {
        const d = days.filter(x => x.dayOfWeek === i)[0];
        return <span key={'d' + i} style={{ padding: '2px 0' }}>{d ? <SessionGlyph cols={d.cols} fill="var(--text)" /> : <SessionGlyph rest />}</span>;
      })}
    </div>
  );
}

// The entry a saved block came from, or null for an import, a community plan or one we no longer list.
function entryOfBlock(b) {
  const key = b && b.sourceRef && b.sourceRef.kind === 'programme' ? b.sourceRef.name : null;
  const f = key ? Training.programmeFamilies().filter(x => x.keys.indexOf(key) >= 0)[0] : null;
  return f ? f.id : null;
}
/* What you have run, newest first, one line per programme: the ones we list by their entry, the rest by
   name. Only a block with a session logged on it counts, so one started by mistake is not "run before". */
function ranBefore(t, runningId) {
  const seen = {}, out = [];
  (t.blocks || []).filter(b => b.id !== runningId).forEach(b => {
    const last = (t.logs || []).reduce((a, l) => l && l.blockId === b.id && l.dateISO > a ? l.dateISO : a, '');
    if (!last) return;
    const entry = entryOfBlock(b), id = entry || 'own:' + b.name;
    if (seen[id]) { if (last > seen[id].last) { seen[id].last = last; seen[id].block = b; } return; }
    seen[id] = { id: id, entry: entry, block: b, last: last }; out.push(seen[id]);
  });
  return out.sort((a, b) => (a.last < b.last ? 1 : -1));
}
const lastRunLabel = (iso) => 'last run ' + (+iso.slice(8, 10)) + ' ' + MONTHS[+iso.slice(5, 7) - 1];

/* One programme, one row: how many days it asks for, as a number you can scan down the page, then its
   name, its size and whose it is. Its week is drawn on the sheet behind it, where there is room to read. */
function ProgrammeRow({ days, name, sub, by, note, last, running, onOpen }) {
  return (
    <button type="button" onClick={onOpen} className={'tl-prog' + (running ? ' on' : '')}>
      <span className="tl-prog-n"><b className="pf">{days}</b><i>days</i></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] leading-tight" style={{ fontWeight: 700 }}>{name}</span>
        <span className="block text-[13px] leading-snug mt-0.5" style={{ color: 'var(--muted)' }}>{sub}</span>
        {(by || last) && <span className="block text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{by}{by && last ? ' · ' : ''}{last && <b style={{ color: 'var(--good-ink)', fontWeight: 600, whiteSpace: 'nowrap' }}>{last}</b>}</span>}
        {note && <span className="block text-[13px] leading-snug" style={{ color: 'var(--text2)' }}>{note}</span>}
      </span>
      <span className="shrink-0" style={{ color: 'var(--link)' }} aria-hidden="true"><Icon.chevron width="18" /></span>
    </button>
  );
}
function entryRow(e) {
  const p = e.show, sets = e.variants.map(v => v.sets), lo = Math.min(...sets), hi = Math.max(...sets);
  return { days: p.daysPerWeek, name: e.family ? e.family.name : p.name,
    sub: [e.family ? e.family.type : p.type, (lo === hi ? lo : lo + '–' + hi) + ' sets'].filter(Boolean).join(' · '), by: programmeBy(e.family || p) };
}

// Every programme is somebody's, credited the way Cook credits a recipe's creator.
function programmeBy(p) { return p.author ? 'by ' + p.author : ''; }

// Everything a card can show about a programme, read off the programme itself so no number here can
// drift from what the block will actually say.
function programmeCards(custom) {
  return Training.PROGRAMMES.map(p => {
    const sum = Training.programmeSummary(p.key, custom);
    const days = p.template.map(d => ({
      name: d.name, focus: d.focus || null, kind: d.kind, dayOfWeek: d.dayOfWeek,
      mins: sessionMins(d.exercises), cols: planCols(d.exercises),
      lines: d.exercises.map(e => ({
        // A programme written to be read in its author's words shows them (see Training.lineTitle).
        names: p.namesAsWritten && e.sourceName && !(e.choice && e.choice.options && e.choice.options.length > 1) ? [e.sourceName]
          : (e.choice && e.choice.options && e.choice.options.length > 1 ? e.choice.options : [e.exerciseId])
          .map(id => (Training.byId(id, custom) || {}).name || id),
        // A slot ("Incline press") is named as the job it is, and marked as yours to pick: no machine
        // is chosen for you before you have said which kit you use.
        slot: e.slot && Training.slotOf(e.slot) ? Training.slotOf(e.slot).name : null,
        slotKey: e.slot || null,
        key: e.sourceName || e.exerciseId,
        sets: Training.setsLabel(e.target), reps: Training.repLabel(e.target),
      })),
    })).sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    return Object.assign({}, sum, { days: days });
  });
}

// The gallery's entries: one per family (see Training.programmeFamilies), each holding the full card
// of every version, so the preview can swap between them without reading anything again.
function programmeEntries(cards) {
  const byKey = {};
  cards.forEach(c => { byKey[c.key] = c; });
  return Training.programmeFamilies().map(f => {
    const variants = f.keys.map(k => byKey[k]).filter(Boolean);
    return { id: f.id, family: f.family, variants: variants, show: variants[0] };
  }).filter(e => e.variants.length);
}
// What a search or a filter pill is asked about an entry: any version that fits, fits.
function entryMatches(e, pick, needle) {
  const fam = e.family;
  return e.variants.some(p => programmeMatches(p, pick)
    && (!needle || [p.type, p.name, p.author, p.blurb, p.setting, p.variant && p.variant.label, fam && fam.name, fam && fam.blurb]
      .filter(Boolean).join(' ').toLowerCase().indexOf(needle) !== -1));
}
// Why the preview opened on the version it did, in words. Null when it is simply the first.
function suggestionWhy(sug, fam) {
  if (!sug) return null;
  const v = fam.variants.filter(x => x.key === sug.key)[0];
  if (!v) return null;
  const label = v.variant.label;
  if (sug.reason === 'priority') return 'Picked ' + label + ' because ' + (Training.MUSCLE_LABEL[sug.muscle] || 'that muscle').toLowerCase() + ' was your priority in ' + sug.blockName + '.';
  if (sug.reason === 'volume') return 'Picked ' + label + ': ' + sug.blockName + ' gave ' + (v.variant.muscles.length > 1 ? 'those muscles' : (Training.MUSCLE_LABEL[v.variant.muscles[0]] || '').toLowerCase()) + ' the least of what they need.';
  return null;
}

// The whole week of one programme, before you commit to it. The recipe hub's preview sheet, for a plan.
function ProgrammePreview({ db, entry, initial, why, onStart, onCustomise, onClose, kit, custom }) {
  const fam = entry.family;
  const [pick, setPick] = useState(initial || entry.variants[0].key);
  const p = entry.variants.filter(v => v.key === pick)[0] || entry.variants[0];
  const diff = useMemo(() => fam ? Training.variantDiff(p.key) : {}, [fam, p.key]);
  const extra = p.additions;
  const [withExtra, setWithExtra] = useState(false);
  const mins = Math.round(p.days.reduce((a, d) => a + d.mins, 0) / Math.max(1, p.days.length));
  const today = Store.todayISO(), monday = nextMondayISO(today), onMonday = new Date(today + 'T00:00:00Z').getUTCDay() === 1;
  const [when, setWhen] = useState(today);
  const now = activeBlock(db), nowProg = now ? Training.blockProgress(now, today) : null;
  const running = now && nowProg && !nowProg.done ? now : null;
  const same = !!(running && running.sourceRef && running.sourceRef.kind === 'programme' && running.sourceRef.name === p.key);
  const next = Training.programmeHasSlots(p.key) ? 'your kit, then your days' : 'your days';
  return (
    <Sheet title={fam ? fam.name : p.name} onClose={onClose} wide z={85}>
      <div className="text-[13px]"><span style={{ color: 'var(--text2)', fontWeight: 600 }}>{p.type}</span> <span style={{ color: 'var(--link)', fontWeight: 600 }}>· {programmeBy(p)} · a Macrosaurus pick</span></div>
      {/* The one decision a family asks, first and in the person's words. Every tap swaps the whole
          sheet below - the week, the sets, the minutes - because each version is a full plan. */}
      {fam && (
        <div>
          <SheetLabel>{fam.question || 'Which version?'}</SheetLabel>
          <div className="grid grid-cols-2 gap-2 mt-2" role="group" aria-label={fam.question || 'Which version?'}>
            {entry.variants.map(v => (
              <button key={v.key} onClick={() => setPick(v.key)} aria-pressed={pick === v.key}
                className={'ms-chip justify-center' + (pick === v.key ? ' on' : '')} style={{ minHeight: 44 }}>
                {v.variant.label}
              </button>
            ))}
          </div>
          <div className="text-[13px] mt-2 leading-snug" style={{ color: 'var(--text2)' }}>
            {p.variant.pitch} <span className="tnum">{p.sets}</span> sets a week.
          </div>
          {why && pick === initial && <div className="text-[12px] mt-1 leading-snug" style={{ color: 'var(--muted)' }}>{why}</div>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <span className="ms-chip on">{p.blurb}</span>
        {p.setting && <span className="ms-chip">{p.setting}</span>}
      </div>
      {(fam ? fam.about : p.about) && <p className="text-[15px] leading-snug">{fam ? fam.about : p.about}</p>}
      <div className="grid grid-cols-4 gap-2 text-center">
        {[[p.daysPerWeek, 'days/wk'], [p.weeks, 'weeks'], [p.sets, 'sets/wk'], [mins, 'min a day']].map(([v, l]) => (
          <SheetBox key={l} className="py-2.5">
            <div className="text-[17px] tnum num" style={{ fontWeight: 700 }}>{v}</div>
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>{l}</div>
          </SheetBox>
        ))}
      </div>
      <WeekGlyphs days={p.days} letters />
      <Section title="The week" className="!mb-0">
        {p.days.map((d, di) => (
          <div key={di} className="py-3" style={di ? { borderTop: '2px solid var(--border)' } : null}>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
              <span className="text-[14px] min-w-0" style={{ fontWeight: 700 }}>
                <span style={{ color: 'var(--link)' }}>{WEEKDAYS[d.dayOfWeek]}</span> · {d.name}
                {d.focus && <span className="text-[13px]" style={{ color: 'var(--muted)', fontWeight: 400 }}> · {d.focus}</span>}
              </span>
              <span className="text-[12px] tnum shrink-0" style={{ color: 'var(--muted)' }}>~{d.mins} min</span>
            </div>
            {d.lines.map((l, li) => (
              <div key={li} className="flex items-baseline justify-between gap-3 text-[13px] leading-snug py-0.5">
                <span className="min-w-0" style={{ color: 'var(--text2)' }}>
                  {l.slot ? <>{l.slot}<span style={{ color: 'var(--muted)' }}> · {kit && kit[l.slotKey] && Training.byId(kit[l.slotKey], custom)
                      ? Training.slotKit(l.slotKey, kit[l.slotKey], custom).toLowerCase() + ' (usual)'
                      : 'your pick'}</span></>
                    : l.names.length > 1
                    ? l.names.map((n, ni) => <React.Fragment key={ni}>{ni ? <span style={{ color: 'var(--muted)' }}> or </span> : null}{n}</React.Fragment>)
                    : l.names[0]}
                  {diff[l.key] && <span className="text-[11px] ml-1.5" style={{ color: 'var(--link)', fontWeight: 700 }}>
                    {diff[l.key].added ? 'added' : '+' + diff[l.key].extra + ' set' + (diff[l.key].extra > 1 ? 's' : '')}
                  </span>}
                </span>
                <span className="tnum shrink-0" style={{ color: 'var(--muted)' }}>{l.sets} × {l.reps}</span>
              </div>
            ))}
          </div>
        ))}
      </Section>
      {/* The gaps the author left, offered and priced, never put in quietly. */}
      {extra && <div><RowToggle label="Fill the gaps" on={withExtra} onClick={() => setWithExtra(!withExtra)} />
        <p className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{extra.note + ' ' + (extra.sets > 0 ? 'Adds ' + extra.sets + (extra.sets === 1 ? ' set' : ' sets') + ' a week. ' : '') + 'Off, it runs exactly as written.'}</p></div>}
      {/* Pinned to the foot of the sheet: the week is long, and the one thing to do with it should
          never be a scroll away. */}
      <div className="sticky bottom-0 -mx-4 px-4 pt-3 pb-1 flex flex-col gap-1.5" style={{ background: 'var(--card)', boxShadow: '0 -2px 0 0 var(--border), 0 40px 0 0 var(--card)' }}>
        <Seg value={when} onChange={setWhen} options={[{ v: today, l: 'Start today' }, { v: monday, l: onMonday ? 'Next Monday' : 'Monday ' + (+monday.slice(8, 10)) + ' ' + MONTHS[+monday.slice(5, 7) - 1] }]} />
        <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
          {same ? 'You are on this now, in week ' + nowProg.week + ' of ' + running.weeks + '. This starts it again from week 1.'
            : running ? 'Takes over from ' + running.name + '. Everything you logged is kept.'
            : 'Next: ' + next + '.'}
        </div>
        <Btn className="w-full" onClick={() => onStart(p.key, when, withExtra && !!extra)}>{same ? 'Start it again' : (running ? 'Switch to ' : 'Start ') + (fam ? p.variant.label : 'this' + (running ? '' : ' programme'))}</Btn>
        {onCustomise && <button type="button" onClick={() => onCustomise(p.key)} className="w-full text-[13px] text-center" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>Customise first</button>}
      </div>
    </Sheet>
  );
}

/* Starting one, in a single question, on the same sheet that shows the week: when. It used to be a second
   sheet on top of the first. Which DAYS comes next, on the page built for it, and everything else is one
   tap away behind "Customise first". */
function nextMondayISO(todayISO) {
  const d = new Date(todayISO + 'T00:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7;            // Monday-first, like every dayOfWeek here
  return new Date(d.getTime() + ((7 - dow) % 7 || 7) * 86400000).toISOString().slice(0, 10);
}

// The same question for a community programme, whose own page is not a sheet.
function StartProgrammeSheet({ db, name, by, onStart, onCustomise, onClose, kitFirst }) {
  const today = Store.todayISO();
  const monday = nextMondayISO(today);
  const isMonday = ((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7) === 0;
  const [when, setWhen] = useState(today);
  const running = activeBlock(db);
  const runningProg = running ? Training.blockProgress(running, today) : null;
  const replaces = running && runningProg && !runningProg.done ? running : null;
  const opts = [[today, 'Today'], ...(isMonday ? [] : [[monday, 'Next Monday']])];
  return (
    <Sheet title="When do you start?" onClose={onClose} z={86}>
      <div className="text-[15px]" style={{ fontWeight: 600 }}>{name}{by ? <span style={{ color: 'var(--muted)', fontWeight: 400 }}> · {by}</span> : null}</div>
      <Seg value={when} onChange={setWhen} options={opts.map(([v, l]) => ({ v: v, l: l }))} />
      <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
        {when === today
          ? 'Week one starts today. ' + (kitFirst ? 'Next, pick your kit and which days you train.' : 'Next, pick which days you train.')
          : 'Week one starts ' + WEEKDAYS_FULL[0] + ' ' + new Date(monday + 'T00:00:00Z').getUTCDate() + ' ' + MONTHS[new Date(monday + 'T00:00:00Z').getUTCMonth()] + '. ' + (kitFirst ? 'Next, pick your kit and which days you train.' : 'Next, pick which days you train.')}
      </div>
      {replaces && (
        <div className="px-3 py-2.5 text-[13px] leading-snug" style={{ background: 'var(--sunk)' }}>
          This replaces {replaces.name}, which is in week {runningProg.week} of {replaces.weeks}. Your logged sessions are kept.
        </div>
      )}
      <Btn className="w-full" onClick={() => onStart(when)}>{kitFirst ? 'Next: your kit' : 'Next: your days'}</Btn>
      {onCustomise && <button onClick={onCustomise} className="w-full text-[13px] text-center" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
        Customise first
      </button>}
    </Sheet>
  );
}

// The gallery: filter pills, a grid of cards, and the preview behind each. Shared by the tab's home
// and the Programmes page, so the two can never show different programmes or different numbers.
function ProgrammeGallery({ db, onStart, onCustomise, onRunAgain, onCommunity, onCommunityAll, className, initial }) {
  const t = tdb(db);
  const list = useMemo(() => programmeCards(t.custom), [t.custom]);
  const entries = useMemo(() => programmeEntries(list), [list]);
  const [pick, setPick] = useState('all');
  const [q, setQ] = useState('');
  // A few of what members are running, under ours: one library rather than two screens that both
  // say "programmes". Fetched quietly; with no connection the section is simply the invitation.
  const [community, setCommunity] = useState([]);
  useEffect(() => {
    let live = true;
    const days = pick[0] === 'd' ? +pick.slice(1) : null;
    const tm = setTimeout(() => {
      browsePublicBlocks({ limit: 3, days: days, search: q }).then(r => { if (live) setCommunity(r || []); }, () => { if (live) setCommunity([]); });
    }, q ? 300 : 0);
    return () => { live = false; clearTimeout(tm); };
  }, [pick, q]);
  const [open, setOpen] = useState(initial || null);
  const [again, setAgain] = useState(null);         // a saved block of your own, about to be run again
  if (!list.length) return null;
  const pills = programmeFilters(list);
  const needle = q.trim().toLowerCase();
  const shown = entries.filter(e => entryMatches(e, pick, needle));
  const openE = open ? entries.filter(e => e.id === open)[0] : null;
  // A family opens on the version that fits what we know about you, and says why.
  const sug = openE && openE.family ? Training.suggestVariant(openE.id, { blocks: t.blocks, custom: t.custom }) : null;
  const now = activeBlock(db), nowProg = now ? Training.blockProgress(now, Store.todayISO()) : null;
  const running = now && nowProg && !nowProg.done ? now : null, runningEntry = entryOfBlock(running);
  const ran = ranBefore(t, running ? running.id : null).filter(r => r.entry ? r.entry !== runningEntry : !!onRunAgain);
  const ranIds = ran.map(r => r.entry).filter(Boolean);
  // Yours answer the same filter and search as ours do.
  const ownFits = (b) => pick !== 'machines' && pick !== 'home' && (pick[0] !== 'd' || (b.daysPerWeek || 0) === +pick.slice(1)) && (!needle || String(b.name).toLowerCase().indexOf(needle) >= 0);
  const mine = ran.filter(r => r.entry ? shown.some(e => e.id === r.entry) : ownFits(r.block));
  const fresh = shown.filter(e => e.id !== runningEntry && ranIds.indexOf(e.id) < 0);
  const nowE = running && runningEntry ? shown.filter(e => e.id === runningEntry)[0] : null;
  const rowOf = (e, more) => <ProgrammeRow key={e.id} {...entryRow(e)} {...more} onOpen={() => setOpen(e.id)} />;
  return (
    <div className={className}>
      <label className="flex items-center gap-2 pl-3 pr-1 field-focus" style={{ minHeight: 52, margin: '2px 2px 14px' }}>
        <span style={{ color: 'var(--muted)' }}><Icon.search width="24" /></span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search programmes, splits or authors"
          aria-label="Search programmes" className="flex-1 min-w-0 bg-transparent outline-none text-[15px]" style={{ minHeight: 44 }} />
      </label>
      {pills.length > 1 && (
        <div className="tl-filters">
          {pills.map(([k, l]) => <button key={k} onClick={() => setPick(k)} aria-pressed={pick === k} className={'ms-chip' + (pick === k ? ' on' : '')}>{l}</button>)}
        </div>
      )}
      {nowE && <Section title="Running now" right={'Week ' + nowProg.week + ' of ' + running.weeks} className="!mb-4">{rowOf(nowE, { running: true, name: running.name })}</Section>}
      {mine.length > 0 && <Section title="Run before" right="Your weights carry over" className="!mb-4">
        {mine.map(r => r.entry ? rowOf(entries.filter(e => e.id === r.entry)[0], { last: lastRunLabel(r.last) })
          : <ProgrammeRow key={r.id} days={r.block.daysPerWeek || (r.block.days || []).length || Training.weekSessions(r.block, 1).length} name={r.block.name} sub={Training.weekSessions(r.block, 1).reduce((a, x) => a + (x.exercises || []).reduce((n, e) => n + (+(e.target || {}).sets || 0), 0), 0) + ' sets'} last={lastRunLabel(r.last)} onOpen={() => setAgain(r.block)} />)}
      </Section>}
      {(fresh.length > 0 || (!mine.length && !nowE)) && <Section title={mine.length || nowE ? 'New to you' : 'Macrosaurus picks'} right={fresh.length ? fresh.length + (fresh.length === 1 ? ' programme' : ' programmes') : null} className="!mb-4">
        {fresh.map(e => rowOf(e, e.family ? { note: e.variants.length + ' versions: ' + e.variants.map(v => v.variant.short.toLowerCase()).join(', ') } : null))}
        {!fresh.length && <div className="text-[13px] py-3" style={{ color: 'var(--muted)' }}>None of ours match. Try All, or another word.</div>}
      </Section>}
      <Section title="From the community" right={onCommunityAll ? { label: 'See all', onClick: onCommunityAll } : null} className="!mb-0">
        {community.map(pub => (
          <Row key={pub.id} title={pub.title}
            icon={<span className="text-[13px]" style={{ color: 'var(--link)', fontWeight: 700 }}>{initialsOf(pub.author_name)}</span>}
            sub={[pub.author_name ? 'by ' + pub.author_name : null, pub.days_per_week ? pub.days_per_week + ' days' : null, pub.runs > 0 ? pub.runs + ' running it' : null].filter(Boolean).join(' · ')}
            onClick={onCommunity ? () => onCommunity(pub) : undefined} />
        ))}
        <p className="text-[13px] leading-snug pt-3" style={{ color: 'var(--muted)' }}>
          Running one of your own? Share it from My programme and it lands here, credited to you.
        </p>
      </Section>
      {openE && <ProgrammePreview key={openE.id} db={db} entry={openE} initial={sug ? sug.key : null} why={openE.family ? suggestionWhy(sug, openE.family) : null}
        kit={t.prefs.kit} custom={t.custom} onClose={() => setOpen(null)}
        onStart={(key, iso, extra) => { setOpen(null); if (extra) onStart(key, iso, { additions: true }); else onStart(key, iso); }}
        onCustomise={onCustomise ? (key) => { setOpen(null); onCustomise(key); } : null} />}
      {again && <Sheet title={again.name} onClose={() => setAgain(null)} z={85}>
        <WeekGlyphs days={Training.weekSessions(again, 1).map(s => ({ dayOfWeek: s.dayOfWeek, cols: planCols(s.exercises) }))} letters />
        <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
          {'Starts today, from week 1, with the same lifts. ' + (running ? 'Takes over from ' + running.name + '. ' : '') + 'Everything you logged is kept.'}
        </div>
        <Btn className="w-full" onClick={() => { const b = again; setAgain(null); onRunAgain(b); }}>{running ? 'Switch to this' : 'Start this programme'}</Btn>
      </Sheet>}
    </div>
  );
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return parts.length ? (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase() : '··';
}

// The gallery as a page, for the routes that are not the tab's home.
function ProgrammesScreen({ db, block, go, onBack, onStart, onCustomise, onRunAgain, onCommunity, onCommunityAll, initial }) {
  const prog = block ? Training.blockProgress(block, Store.todayISO()) : null;
  const running = !!(block && prog && !prog.done);
  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Back" title="Programmes" />
      <ProgrammeGallery db={db} initial={initial} onStart={onStart} onCustomise={onCustomise} onRunAgain={onRunAgain} onCommunity={onCommunity} onCommunityAll={onCommunityAll} className="mb-5" />
      {go && <Section menu title="Yours" className="!mb-4">
        {running && <Row icon={<Icon.dumbbell width="24" />} title={block.name} sub="Its days, your kit, coverage and review" onClick={() => go('block')} />}
        <Row icon={<Icon.history width="24" />} title="Saved programmes" sub="Everything you have started, saved or imported" onClick={() => go('blocks')} />
        {!running && <Row icon={<Icon.sliders width="24" />} title="Imports and settings" sub="Bring your history, units and rest" onClick={() => go('block')} />}
      </Section>}
    </div>
  );
}

/* Merge days: pick the sessions, see what one session made of them looks like, apply it to this
   week only. Everything shown here is Training.mergePlan, which is also exactly what mergeSessions
   applies, so the preview cannot promise a session the button does not build. */
function MergeDaysSheet({ block, week, logs, custom, today, restSec, initial, onApply, onClose }) {
  const open = Training.weekSessions(block, week).filter(s => !(logs || []).some(l => l && l.sessionId === s.id && !Training.isDraft(l)));
  const suggestions = useMemo(() => Training.mergeSuggestions(block, week, { logs, custom, todayISO: today }), [block, week, logs, custom, today]);
  const [ids, setIds] = useState(() => (initial && initial.length ? initial : (suggestions[0] ? suggestions[0].ids : [])));
  const plan = ids.length >= 2 ? Training.mergePlan(block, ids, { logs, custom, todayISO: today }) : null;
  const nm = (id) => (Training.byId(id, custom) || {}).name || id;
  const short = (n) => String(n || '').split(' - ')[0];
  const toggle = (id) => setIds(ids.indexOf(id) === -1 ? ids.concat([id]) : ids.filter(x => x !== id));
  const MUSCLE = Training.MUSCLE_LABEL || {};
  return (
    <Sheet title="Merge days" onClose={onClose} wide z={85}>
      <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
        One session instead of several, for week {week} only. The week after goes back to your normal plan.
      </div>
      <div>
        <SheetLabel>Which sessions?</SheetLabel>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {open.map(s => {
            const on = ids.indexOf(s.id) !== -1;
            return (
              <button key={s.id} onClick={() => toggle(s.id)} aria-pressed={on}
                className="px-3 py-2 text-[13px]" style={{
                  border: '2px solid ' + (on ? 'var(--accent)' : 'var(--border)'),
                  background: on ? 'color-mix(in srgb, var(--accent) 16%, var(--card))' : 'var(--card)',
                  fontWeight: on ? 600 : 400,
                }}>
                {short(s.name)}{WEEKDAYS[s.dayOfWeek] ? <span style={{ color: 'var(--muted)', fontWeight: 400 }}> · {WEEKDAYS[s.dayOfWeek]}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      {ids.length < 2 && (
        <div className="text-[13px]" style={{ color: 'var(--muted)' }}>Pick two or more.</div>
      )}
      {plan && !plan.ok && (
        <div className="text-[13px]" style={{ color: 'var(--warn-ink)' }}>{plan.reason}</div>
      )}
      {plan && plan.ok && (
        <>
          <SheetBox className="p-3">
            <div className="text-[15px] font-bold">{plan.name}</div>
            <div className="text-[12px] mt-1 leading-snug" style={{ color: 'var(--muted)' }}>
              <span className="tnum">{plan.sets} sets</span>, about {sessionMins(plan.rows.map(r => r.line), restSec)} min. Run separately they would be <span className="tnum">{plan.wasSets}</span>.{' '}
              {plan.ref
                ? 'Sized like your ' + plan.ref.name + ' day, using the ' + short(plan.name).replace(/ \+ /g, ' and ') + ' exercises.'
                : 'No day in your week matches, so each muscle gets its share of one session.'}
            </div>
          </SheetBox>
          <div>
            {plan.rows.map((r, i) => (
              <div key={i} className="flex items-baseline justify-between gap-3 py-2 text-[13px]" style={{ borderTop: i ? '1px solid var(--hairline)' : 'none' }}>
                <span className="min-w-0">
                  <span className="block truncate">{nm(r.line.exerciseId)}</span>
                  <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>
                    {r.kept ? 'Kept from ' + r.from + ': nothing you merged does this'
                      : r.guard ? r.from + ', kept so ' + (MUSCLE[r.guard] || 'that muscle').toLowerCase() + ' still gets trained this week'
                      : r.from}
                  </span>
                </span>
                <span className="tnum shrink-0" style={{ color: 'var(--text2)' }}>{Training.setsLabel(r.line.target)} × {Training.repLabel(r.line.target)}</span>
              </div>
            ))}
          </div>
          {plan.left.length > 0 && (
            <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
              Left out this week: {plan.left.map(l => nm(l.exerciseId)).join(', ')}.
            </div>
          )}
          <button onClick={() => onApply(ids)} className="pixel-btn w-full text-[15px]" style={{ minHeight: 48, fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)' }}>
            Merge for week {week}
          </button>
        </>
      )}
    </Sheet>
  );
}

function TrainHome({ db, update, showToast, isPremium, onUpgrade, onTalk, block, onOpen, onResume, onFreeform, go, onStartProgramme, onCustomiseProgramme }) {
  const t = tdb(db);
  const today = Store.todayISO();
  const units = t.prefs.units;
  // The landmarks of the block being LOOKED at. Somebody running an imported min-max block while
  // the wizard is still set to the volume model was being told a complete six-set chest week was
  // short on chest - the app disagreeing with a plan it is running, in a bar with no explanation.
  const prog = block ? Training.blockProgress(block, today) : null;
  const nextUp = block && block.sourceRef && block.sourceRef.kind === 'programme' ? Training.nextVariant(block.sourceRef.name) : null;
  const thisWeek = block && prog ? weekPlan(block, prog.week, t.logs) : [];
  // The swaps you keep making, offered once as something the gym can remember. Only when there is a
  // gym to remember them at and only until you have answered either way.
  const homeGym = currentGym(db);
  const seeds = homeGym && !t.prefs.sawGymSeed ? Training.suggestGymMachines(t.logs, t.blocks, t.custom, homeGym) : [];
  /* Move a session to another day by dropping it there. THIS week only - every week carries its own
     copy of the session, so next Thursday is not touched - which is the same thing the "move" on a
     session's own screen does, and what somebody means when the gym is shut. A session with anything
     logged against it is a record and stays put. */
  function moveSessionDay(sessionId, key) {
    // A map cell is "week:day"; a plain day is this session's own week.
    const at = String(key).split(':'), dow = +at[at.length - 1];
    const sess = (block.sessions || []).filter(x => x.id === sessionId)[0];
    const row = sess ? { session: sess } : null;
    if (sess && at.length > 1 && +at[0] !== (sess.week || 1)) {
      if (showToast) showToast('A session moves within its own week.');
      return;
    }
    if (!row || !(dow >= 0 && dow <= 6) || row.session.dayOfWeek === dow) return;
    const was = row.session.dayOfWeek;
    const apply = (to) => trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === block.id)[0];
      const s = b && (b.sessions || []).filter(x => x.id === sessionId)[0];
      if (s) Training.setSessionDay(s, to);
    });
    apply(dow);
    if (showToast) showToast(row.session.name.split(' - ')[0] + ' moved to ' + WEEKDAYS_FULL[dow] + ((sess.week || 1) === prog.week ? ' this week.' : ', week ' + sess.week + '.'), 'Undo', () => apply(was));
  }
  const zone = useDragToZone({
    onDrop: moveSessionDay,
    canDrag: (id) => !t.logs.some(l => l.sessionId === id && !Training.isDraft(l)),
    label: (id) => { const r = ((block && block.sessions) || []).filter(x => x.id === id)[0]; return r ? r.name.split(' - ')[0] : ''; },
    disabled: !block || !prog || prog.done,
  });
  // A session started this morning and left half-way is NOT one of the week's done sessions, and
  // counting it as one was how walking out of the gym read as the week ticking itself off.
  // The next session is the one you are in the middle of, if there is one, and otherwise the first
  // this week with nothing logged against it. Every OTHER session stays tappable too: real weeks do
  // not run in order, and an app that only lets you do "the next one" makes you fight it the first
  // time you swap legs to Thursday.
  const live = thisWeek.filter(x => x.live)[0];
  const next = live || thisWeek.filter(x => !x.log)[0];
  // What you finished today stays in front of you today. The next one waits its turn, by name.
  const doneNow = live ? null : thisWeek.filter(x => x.log && !x.live && (x.log.dateISO === today || (x.log.endedAt && new Date(x.log.endedAt).toDateString() === new Date().toDateString())))
    .sort((a, b) => ((a.log.endedAt || '') < (b.log.endedAt || '') ? 1 : -1))[0] || null;
  // Coverage is deliberately NOT computed here any more. See the note further down: a volume gap is
  // a question for the build screens, and this one is about the week you are actually running.
  const blockDone = prog && prog.done;
  const isDeload = block && prog && Training.weekSessions(block, prog.week).some(s => s.deload);
  // The opening week of a min-max block is deliberately a rep or two short of where the rest of it
  // lives, and nothing said so until you opened a movement and read the RIR. It is the week people
  // quit a programme over, thinking it is too soft.
  const isIntro = !!(block && prog && prog.week === 1 && (Training.SHAPES[block.shape] || {}).intro);
  // Monday-first, like every dayOfWeek in this module. app.jsx counts from Sunday because it indexes
  // Date.getDay(); borrowing that here would move every session by a day.
  const todayDow = (new Date(today + 'T00:00:00').getDay() + 6) % 7;
  const [askOpen, setAskOpen] = useState(false);   // "Ask Chompers", from the More list (round 11)
  /* ---- merging days: fewer gym days this week than the plan has ----
     Two or more of the week's unlogged sessions become one, for THAT week only (Training.mergeSessions).
     `mergeOpen` is the sheet, holding the ids it opens with: the best suggestion when the nudge opened
     it, nothing when the footer did. */
  const [mergeOpen, setMergeOpen] = useState(null);
  const overbooked = !!(block && prog && Training.weekOverbooked(block, t.logs, today));
  const mergeTop = overbooked ? (Training.mergeSuggestions(block, prog.week, { logs: t.logs, custom: t.custom, todayISO: today })[0] || null) : null;
  function applyMerge(ids) {
    let made = null;
    trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === block.id)[0];
      if (!b) return;
      const r = Training.mergeSessions(b, ids, { logs: tr.logs, custom: tr.custom, todayISO: today });
      if (r.ok) made = r.session;
    });
    setMergeOpen(null);
    if (made && showToast) {
      const id = made.id;
      showToast(made.name + ' merged for this week.', 'Undo', () => trainUpdate(update, (tr) => {
        const b = tr.blocks.filter(x => x.id === block.id)[0];
        if (b) Training.splitSession(b, id, { logs: tr.logs });
      }));
    }
  }
  function splitMerge(session) {
    trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === block.id)[0];
      if (b) Training.splitSession(b, session.id, { logs: tr.logs });
    });
    if (showToast) showToast(session.name + ' split back into ' + session.merged.from.length + ' sessions.');
  }

  /* ---- a session you stepped out of ----
     Stepping out of the player no longer ends anything, so the tab has to carry the session back.
     For a PLANNED session in the week you are looking at, the block card below already does exactly
     that - "In progress", how many sets you are in, and a button reading "Carry on with Upper 1" -
     and a second banner saying the same thing would be one more button to choose between, which is
     the complaint this whole change is answering.

     So this covers only what that card cannot see: a freeform session, a session on an account with
     no block running, and the moments you are reading a different week.

     And only when there is something to carry. Opening a session, ticking nothing and stepping back
     out leaves a pointer but no work, and "Still open - nothing ticked yet" next to the block card's
     own "Open Lower B" is two buttons for one session, which is the complaint this is answering. No
     ticks, no banner: the ordinary way in is the right one. */
  const openRec = openRecord(db);
  const resumeCovered = !!(block && !blockDone && live);
  const resume = openRec && !resumeCovered ? (() => {
    const log = openRec.logId
      ? t.logs.filter(l => l.id === openRec.logId)[0]
      : t.logs.filter(l => openRec.sessionId ? l.sessionId === openRec.sessionId : !l.sessionId)
        .slice().sort((a, b) => (a.dateISO < b.dateISO ? 1 : -1))[0];
    const blk = openRec.blockId ? t.blocks.filter(b => b.id === openRec.blockId)[0] : null;
    const sess = blk && openRec.sessionId ? (blk.sessions || []).filter(x => x.id === openRec.sessionId)[0] : null;
    const ticked = ((log && log.sets) || []).filter(x => x.done && (x.type || 'work') !== 'warmup').length;
    if (!ticked) return null;
    const name = (sess && sess.name) || (log && log.name) || 'Empty session';
    return { name: name.split(' - ')[0], ticked: ticked };
  })() : null;

  /* CHOMPERS ON TRAIN (design 48, round 11). The coach's one line, inside the session card (a stalled
     lift: swap it or keep it). A session whose day has gone by is not a question any more: the card
     says when it was for, and Start does it now. */
  const coach = seeds.length || resume ? null : (() => {
        const sum = Training.trainingSummary(db.training, today);
        const ta = Game.trainingAsk(sum, new Date().getHours());
        // "Keep it" is a full answer: that lift's stall isn't raised again in this block. And a stall is
        // only news on the day you are about to do the lift.
        const kept = (t.prefs.stallKept || []);
        const mine = next && !live ? (next.session.exercises || []).map(e => (Training.byId(e.exerciseId, t.custom) || {}).name) : [];
        const stuck = block && !blockDone ? ((sum && sum.stalledLifts) || []).filter(l => mine.indexOf(l) >= 0 && kept.indexOf(block.id + ':' + l) < 0)[0] : null;
        const line = stuck ? stuck + ' hasn\u2019t moved in a month. Swapping it usually helps more than pushing.'
          : ta && ta.kind === 'lapsed' && !live ? ta.days + ' days since your last session. The block is where you left it.'
          : null;
        const stallItems = stuck ? [
          { key: 'swap', label: 'Swap it', onClick: () => go('builder', { blockId: block.id, from: 'home' }) },
          { key: 'keep', label: 'Keep it', onClick: () => trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { stallKept: (tr.prefs.stallKept || []).concat([block.id + ':' + stuck]) }); }) },
        ] : null;
        // Training is logged in the session player, never typed: this box only decides and answers.
        if (!line) return null;
        return { text: line, items: stallItems };
  })();

  /* ---- THE SESSION IN FRONT OF YOU ----
     The next one, unless you have tapped another on the map. Any session of the block can stand here,
     so reading ahead, looking back and doing Thursday's on Tuesday are all the same tap. */
  const [pick, setPick] = useState(null);          // session id tapped on the map
  const [changing, setChanging] = useState(false);
  const [moving, setMoving] = useState(false);
  const [allWeeks, setAllWeeks] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);     // the whole block as a map, instead of one week by name
  const [weekAt, setWeekAt] = useState(null);        // the week the list is showing, when it isn't this one
  const [plan, setPlan] = useState(false);           // the programme behind this week: its weeks, days and history
  const plans = useMemo(() => (block && prog ? Array.from({ length: block.weeks || 1 }, (_, i) => weekPlan(block, i + 1, t.logs)) : []), [block, t.logs, today]);
  const rows = plans.reduce((a, w) => a.concat(w), []);
  const hero = (pick && rows.filter(x => x.session.id === pick)[0]) || doneNow || next || null;
  const heroLive = !!(hero && hero.live), heroDone = !!(hero && hero.log && !hero.live);
  const heroLeft = heroLive && Training.sessionState(hero.log, today, Date.now()) === 'left';
  const heroWeek = hero ? hero.session.week || 1 : 1;
  const mergeWeek = block && prog && !blockDone ? (hero ? heroWeek : prog.week) : null;
  const mergeable = mergeWeek != null ? (plans[mergeWeek - 1] || []).filter(x => !x.log) : [];
  const isNext = !!(hero && next && hero.session.id === next.session.id);
  const short = (s) => s.name.split(' - ')[0];
  const items = useMemo(() => (hero && !heroDone ? Training.applyGym(Training.sessionItems(hero.session), homeGym, t.custom, block) : []), [hero && hero.session, heroDone, homeGym, t.custom, block]);
  // What a lift did the time before a given session: what decides whether a set was a beat.
  const before = useMemo(() => {
    const seen = {};
    const logs = t.logs.slice().sort((a, b) => (a.dateISO < b.dateISO ? -1 : 1));
    return (exId, log) => {
      const key = exId + '|' + log.id;
      if (seen[key]) return seen[key];
      let out = [];
      for (let i = logs.length - 1; i >= 0; i--) {
        if (logs[i].id === log.id || logs[i].dateISO >= log.dateISO) continue;
        out = (logs[i].sets || []).filter(s => s.exerciseId === exId && s.done && (!s.type || s.type === 'work'));
        if (out.length) break;
      }
      return (seen[key] = out);
    };
  }, [t.logs]);
  const nameLine = (it) => {
    const sl = Training.lineSlot(block, it);
    if (sl && !sl.answered && Training.slotOf(sl.key)) return Training.slotOf(sl.key).name;
    return Training.lineTitle(block, it, t.custom);
  };
  const heroCols = !hero ? [] : hero.log ? (() => {
    // A log keeps lifts by line, so each column can say what it is and what was done on it.
    const ids = [], by = {}, asked = (k) => +(((hero.log.itemTargets || {})[k] || {}).sets) || 0;
    Training.oneRowEach(hero.log.sets).forEach(s => { if ((s.type || 'work') === 'warmup') return; const k = s.itemId || s.exerciseId; if (!by[k]) { by[k] = []; ids.push(k); } by[k].push(s); });
    return ids.filter(k => by[k].some(s => s.done || !s.optional)).map((k) => {
      const ex = by[k][0].exerciseId, work = by[k].filter(s => !s.type || s.type === 'work'), did = work.filter(s => s.done);
      const spec = Training.loadSpecFor(ex, { gym: homeGym, custom: t.custom, prefs: t.prefs }), was = before(ex, hero.log);
      const top = did.length ? +did[0].weightKg || 0 : 0;
      const lo = +((by[k][0].target || {}).repLow) || 0;
      return { key: k, name: (Training.byId(ex, t.custom) || {}).name || ex, of: heroDone && asked(k) ? Math.max(did.length, Math.min(asked(k), by[k].filter(s => !s.optional).length)) : by[k].filter(s => !s.optional).length, did: by[k].filter(s => s.done).length,
        plan: !did.length ? 'Not done' : top > 0 || isBodyweightLift(ex, t.custom) ? lbLoad(top, ex, spec, units, t.custom) + ' ×' : '',
        reps: did.map((s, i) => ({ n: s.reps, kg: +s.weightKg > 0 ? String(Training.toMachine(s.weightKg, spec)) : 'BW', up: setState(Object.assign({}, s, { lastTime: s.lastTime || was[i] || was[was.length - 1] || null }), lo) === 'up' })) };
    });
  })() : items.map((it, i) => {
    const spec = Training.loadSpecFor(it.exerciseId, { gym: homeGym, custom: t.custom, prefs: t.prefs });
    // The weight the session will open on, worked out the way it works it out, so the two never differ.
    const first = Training.prefillSets(it, t.logs, t.custom, { style: block.style, spec: spec }).sets[0] || {};
    const kg = +first.weightKg || (first.lastTime ? +first.lastTime.weightKg || 0 : 0), known = !!first.lastTime;
    return { key: it.id || i, name: nameLine(it), of: +it.target.sets || 1, did: 0, known: known,
      plan: Training.setsLabel(it.target) + ' × ' + (known && (kg > 0 || isBodyweightLift(it.exerciseId, t.custom)) ? lbLoad(kg, it.exerciseId, spec, units, t.custom) : Training.repLabel(it.target).replace('-', '–')) };
  });
  const heroSets = heroCols.reduce((a, c) => a + c.of, 0), heroDid = heroCols.reduce((a, c) => a + c.did, 0);
  const heroUps = heroCols.reduce((a, c) => a + (c.reps || []).filter(x => x.up).length, 0);
  const heroLate = !!(hero && !hero.log && heroWeek === prog.week && hero.session.dayOfWeek < todayDow);
  const heroDay = !hero ? '' : heroWeek === prog.week && hero.session.dayOfWeek === todayDow ? 'Today'
    : (WEEKDAYS_FULL[hero.session.dayOfWeek] || 'No day set') + (heroWeek !== prog.week ? ', week ' + heroWeek : '');
  const listWeek = !block || !prog ? 1 : Math.min(plans.length || 1, Math.max(1, weekAt || (hero ? heroWeek : prog.week)));
  const open = (x) => { setWeekAt(null); setPick(x.session.id); setPlan(false); try { window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); } catch (_) {} };

  // The programme's own gap, offered once: what nothing in the week trains directly.
  const addKey = block && !blockDone && block.sourceRef && block.sourceRef.kind === 'programme' && !block.sourceRef.additions ? block.sourceRef.name : null;
  const gap = addKey && (Training.PROGRAMME_ADDITIONS[addKey] || {}).short && (t.prefs.addAsked || []).indexOf(block.id) < 0 ? Training.PROGRAMME_ADDITIONS[addKey] : null;
  const gapAnswered = (tr) => { tr.prefs = Object.assign({}, tr.prefs, { addAsked: (tr.prefs.addAsked || []).concat([block.id]) }); };
  function addGap() {
    const was = JSON.parse(JSON.stringify(block));
    trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === block.id)[0];
      if (b) Training.addToRunning(b, { fromWeek: prog.week, logs: tr.logs, custom: tr.custom });
      gapAnswered(tr);
    });
    showToast && showToast('Added from this week on. Each one says it is ours.', 'Undo', () => trainUpdate(update, (tr) => {
      const i = tr.blocks.findIndex(x => x.id === was.id);
      if (i >= 0) tr.blocks[i] = Object.assign({}, tr.blocks[i], { sessions: was.sessions, sourceRef: was.sourceRef });
    }));
  }

  /* ---- WHAT YOUR DINOSAUR SAYS ----
     One thing at a time, the most useful first, with at most two answers under it. Everything else
     it could say is behind Change or Programme, so the page never stacks up notes. */
  const nameOf = (id) => (Training.byId(id, t.custom) || {}).name || id;
  const seeded = () => trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { sawGymSeed: true }); });
  const tabsWeek = !block || !prog ? 1 : hero ? heroWeek : prog.week;
  const tabRows = (plans[tabsWeek - 1] || []);
  const leftNow = thisWeek.filter(x => !x.log || x.live).length;
  // The same session a week earlier and a week later: flipping the book back.
  const sameIn = (w) => hero ? (plans[w - 1] || []).filter(x => x.session.name === hero.session.name || (hero.session.dayId && x.session.dayId === hero.session.dayId))[0] || null : null;
  const older = hero && !heroLive ? sameIn(heroWeek - 1) : null;
  const olderDone = older && older.log ? older : null;
  const voice = !block || blockDone ? null : !hero ? { text: 'Week ' + prog.week + ' done. That is all ' + thisWeek.length + ' sessions.' }
    : heroLeft ? { text: 'You left this at ' + heroDid + ' of ' + heroSets + ' sets. Carry on?', items: [{ key: 'end', label: 'Finish it there', onClick: () => trainUpdate(update, (tr) => {
        const l = tr.logs.filter(x => x.id === hero.log.id)[0];
        if (l) l.endedAt = l.touchedAt || l.startedAt || new Date().toISOString();
        if (tr.open && tr.open.sessionId === hero.session.id) delete tr.open;
      }) }] }
    : heroLive ? { text: heroDid + ' of ' + heroSets + ' sets in. Carry on.' }
    : heroDone && doneNow && doneNow.session.id === hero.session.id ? { text: (heroUps ? lbMany(heroUps, 'set') + ' beat last time.' : 'Done for today.') + (next ? ' Next is ' + short(next.session) + '.' : '') }
    : heroDone ? { text: heroUps ? lbMany(heroUps, 'set') + ' beat the time before.' : 'Done, and in the book.' }
    : hero.session.merged ? { text: hero.session.name + ' merged for this week. Next week is back to normal.', items: [{ key: 'split', label: 'Split back', onClick: () => { setPick(null); splitMerge(hero.session); } }] }
    : !isNext ? { text: (heroDay === 'Today' ? 'Today' : heroDay) + '. You can do it early.' }
    : seeds.length ? { text: 'You keep swapping ' + nameOf(seeds[0].from) + ' for ' + nameOf(seeds[0].to) + (seeds.length > 1 ? ' (and ' + (seeds.length - 1) + ' more like it)' : '') + '. Remember ' + (seeds.length > 1 ? 'those' : 'that') + ' for ' + homeGym.name + '?',
        items: [{ key: 'yes', label: 'Yes, remember', onClick: () => {
          seeds.forEach(p => rememberAtGym(update, homeGym.id, p.from, p.to)); seeded();
          showToast && showToast('Remembered at ' + homeGym.name + '. Change it any time in Training settings.');
        } }, { key: 'no', label: 'Not now', onClick: seeded }] }
    : coach ? { text: coach.text, items: coach.items }
    : overbooked && mergeTop ? { text: 'Short on days? Merge ' + mergeTop.name + ' into one session' + (mergeTop.plan.ref ? ' the size of your ' + mergeTop.plan.ref.name + ' day' : '') + '.', items: [{ key: 'show', label: 'Show me', onClick: () => setMergeOpen({ ids: mergeTop.ids }) }] }
    : gap ? { text: gap.short, items: [{ key: 'add', label: 'Add both', onClick: addGap }, { key: 'no', label: 'Not now', onClick: () => trainUpdate(update, gapAnswered) }] }
    : isDeload ? { text: 'Deload week. Lighter on purpose.' }
    : isIntro ? { text: 'Intro week. It should feel easy.' }
    : { text: items.length && heroCols.some(c => c.known) ? 'Beat last time by one rep.' : 'New page. Find your weights.' };

  // Four weeks at a time, with the one you are in second, so a long block still fits a phone.
  const total = plans.length;
  const from = total <= 4 || allWeeks ? 1 : Math.max(1, Math.min(prog.week - 1, total - 3));
  const weeksShown = plans.map((w, i) => i + 1).filter(w => allWeeks || total <= 4 || (w >= from && w < from + 4));
  const lost = thisWeek.filter(x => !(x.session.dayOfWeek >= 0 && x.session.dayOfWeek <= 6));
  const buddyCalled = ((db.buddy || {}).hatched === false ? null : (db.buddy || {}).name) || 'Chompers';

  // Any note that asks something: its answers, straight under the words.
  const answers = voice && voice.items && voice.items.length > 0 && (
    <div className="lb-answers">{voice.items.map((x, i) => <button key={x.key} type="button" className="tl-link" style={i ? { color: 'var(--muted)' } : null} onClick={x.onClick}>{x.label}</button>)}</div>
  );
  const running = block && !blockDone;

  /* ---- PROGRAMME ---- everything about the plan that is not this session: its weeks, moving days,
     what has been merged, and the ways off to history and the other programmes. */
  const programme = running && plan && (
    <div className="fade-in">
      <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => { setPlan(false); setMapOpen(false); setWeekAt(null); }}>Back to this week</button>
      <h1 className="text-[25px] mb-4" style={{ fontWeight: 700, lineHeight: '30px' }}>{block.name}</h1>
        {/* ---- the block, as every session in it ----
            One row a week, one cell a day, each cell the session itself. How far through you are, what
            this week holds and what went up are one picture instead of a meter, a strip and a count. */}
        <section className="mb-5" aria-label={'Week ' + prog.week + ' of ' + block.weeks}>
          <div className="flex items-baseline justify-between gap-3 mb-1.5">
            <h2 className="text-[17px]" style={{ fontWeight: 700 }}>{mapOpen ? 'All ' + block.weeks + ' weeks' : listWeek === prog.week ? 'This week' : listWeek === prog.week + 1 ? 'Next week' : 'Week ' + listWeek}</h2>
            <span className="text-[13px]" style={{ color: 'var(--muted)' }}>{listWeek !== prog.week && !mapOpen ? plans[listWeek - 1].length + ' sessions' : thisWeek.length - thisWeek.filter(x => x.log && !x.live).length ? leftNow + ' of ' + thisWeek.length + ' sessions left' : 'This week is done'}</span>
          </div>
          {!mapOpen && (<>
            {plans[listWeek - 1].filter(x => x.session.dayOfWeek != null).map(x => {
              const s = x.session, on = !!(hero && s.id === hero.session.id), nxt = !!(next && s.id === next.session.id);
              const cols = x.log ? logCols(x.log, before) : planCols(Training.sessionItems(s), nxt ? 'next' : 'todo');
              const day = listWeek === prog.week && s.dayOfWeek === todayDow ? 'Today' : WEEKDAYS_FULL[s.dayOfWeek];
              const state = x.live ? 'In progress' : x.log ? 'Done' : nxt ? 'Up next' : '';
              const n = cols.reduce((a, c) => a + c.length, 0), did = cols.reduce((a, c) => a + c.filter(v => v === 'done' || v === 'up').length, 0);
              return (
                <button key={s.id} type="button" className="tl-sess" aria-pressed={on} onClick={() => open(x)}
                  aria-label={short(s) + ', ' + WEEKDAYS_FULL[s.dayOfWeek] + (listWeek !== prog.week ? ', week ' + listWeek : '') + (state ? ', ' + state.toLowerCase() : '')}>
                  <SessionGlyph cols={cols} w={48} />
                  <span className="min-w-0 flex-1"><span className="block text-[16px] truncate" style={{ fontWeight: 600 }}>{short(s)}</span>
                    <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{day} · {x.log && did < n ? did + ' of ' + n : n} sets</span></span>
                  {state && <span className="text-[13px] shrink-0" style={{ fontWeight: 600, color: x.log && !x.live ? 'var(--good-ink)' : 'var(--link)' }}>{state}</span>}
                  <Icon.chevron width="16" style={{ color: 'var(--muted)', flexShrink: 0 }} />
                </button>
              );
            })}
            <div className="tl-weeks">
              {listWeek > 1 ? <button type="button" onClick={() => setWeekAt(listWeek - 1)} aria-label="The week before"><Icon.chevron width="16" style={{ transform: 'scaleX(-1)' }} />Week {listWeek - 1}</button> : <span />}
              <span aria-live="polite">Week {listWeek} of {block.weeks}</span>
              {listWeek < block.weeks ? <button type="button" onClick={() => setWeekAt(listWeek + 1)} aria-label="The week after">Week {listWeek + 1}<Icon.chevron width="16" /></button> : <span />}
            </div>
          </>)}
          {mapOpen && (<>
          <div className="tl-map text-[12px] text-center" style={{ color: 'var(--muted)' }} aria-hidden="true">
            <span />{WEEK_LETTERS.map((l, i) => <span key={i} style={i === todayDow ? { color: 'var(--text)', fontWeight: 700 } : null}>{l}</span>)}
          </div>
          {weeksShown.map(w => (
            <div key={w} className="tl-map">
              <span className="num text-[14px]" style={{ color: w === prog.week ? 'var(--text)' : 'var(--muted)' }} aria-hidden="true">{w}</span>
              {Array.from({ length: 7 }, (_, dow) => {
                const on = plans[w - 1].filter(x => x.session.dayOfWeek === dow);
                const drop = w >= prog.week ? zone.zoneProps(w + ':' + dow) : {};
                const hot = zone.dragging != null && zone.over === w + ':' + dow;
                if (!on.length) return <div key={dow} className="tl-cell" {...drop} style={hot ? { background: 'var(--sunk)', borderColor: 'var(--text)' } : null} role="note" aria-label={WEEKDAYS_FULL[dow] + (w !== prog.week ? ', week ' + w : '') + ', rest day'}><SessionGlyph rest /></div>;
                // Two sessions on one day: the first tap shows one, the next tap the other.
                const i = on.findIndex(x => hero && x.session.id === hero.session.id), x = on[Math.max(0, i)];
                const nxt = !!(next && x.session.id === next.session.id);
                const g = zone.cellProps(x.session.id, w + ':' + dow);
                return (
                  <button key={dow} type="button" className="tl-cell" {...drop} onPointerDown={g.onPointerDown}
                    onClick={() => { if (zone.justDropped()) return; open(on[(i + 1) % on.length]); }}
                    aria-pressed={i >= 0} style={Object.assign({}, g.style, i >= 0 || hot ? { background: 'var(--card)', borderColor: 'var(--text)' } : null, zone.dragging === x.session.id ? { opacity: 0.5 } : null)}
                    aria-label={short(x.session) + ', ' + WEEKDAYS_FULL[dow] + (w !== prog.week ? ', week ' + w : '') + (x.live ? ', in progress' : x.log ? ', done' : nxt ? ', up next' : '') + (on.length > 1 ? ', and ' + (on.length - 1) + ' more' : '')}>
                    <SessionGlyph cols={x.log ? logCols(x.log, before) : planCols(Training.sessionItems(x.session), nxt ? 'next' : 'todo')} />
                    {on.length > 1 && <span className="text-[11px]" style={{ position: 'absolute', right: 2, top: 0, color: 'var(--link)', fontWeight: 700 }}>+{on.length - 1}</span>}
                  </button>
                );
              })}
            </div>
          ))}
          {zone.ghostNode}
          <p className="text-[13px] mt-1.5" style={{ color: 'var(--muted)' }}>Tap a day to see it. Hold and drag to move it.</p>
          </>)}
          {(mapOpen || plans[listWeek - 1].some(x => x.log)) && <div className="flex flex-wrap items-center gap-x-4 text-[12px] mt-1.5" style={{ color: 'var(--muted)' }}>
            {[['--set-done', 'Set done'], ['--set-up', 'Beat last time'], ['--set-todo', 'To come']].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5"><i aria-hidden="true" style={{ width: 9, height: 9, background: 'var(' + c + ')' }} />{l}</span>
            ))}
             {mapOpen && total > 4 && <button type="button" className="tl-link ml-auto" style={{ padding: 0, fontSize: 13 }} onClick={() => setAllWeeks(!allWeeks)}>{allWeeks ? 'Fewer weeks' : 'All ' + total + ' weeks'}</button>}
          </div>}
          <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => { setMapOpen(!mapOpen); setWeekAt(null); }}>{mapOpen ? 'See one week at a time' : 'See all ' + total + ' weeks'}</button>
          {lost.map(x => (
            <button key={x.session.id} type="button" className="tl-opt" onClick={() => open(x)}><span className="text-[15px]" style={{ fontWeight: 600 }}>{short(x.session)}</span><span className="text-[13px]" style={{ color: 'var(--muted)' }}> · no day set</span></button>
          ))}
        </section>

        {thisWeek.filter(x => x.session.merged).map(({ session, log }) => (
          <div key={session.id} className="flex items-center justify-between gap-3 text-[13px] mb-3" style={{ color: 'var(--muted)' }}>
            <span className="min-w-0">{session.name} merged for this week. Next week is back to normal.</span>
            {!log && <button onClick={() => splitMerge(session)} className="tl-link" style={{ fontSize: 13 }}>Split back</button>}
          </div>
        ))}
      <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => go('schedule', { blockId: block.id })}>Change training days</button>
      <nav className="tl-ways" aria-label="More in Train">
        <button type="button" onClick={() => go('progress')}>History</button>
        {block && !blockDone ? <button type="button" onClick={() => go('programmes', { from: 'home' })}>Programmes</button> : <button type="button" onClick={() => go('block')}>My training</button>}
        {onFreeform && <button type="button" onClick={onFreeform}>Empty session</button>}
      </nav>
      {onTalk && typeof TabBox === 'function' && (
        <button type="button" className="tl-link w-full" onClick={() => { setAskOpen(true); setTimeout(() => { const el = document.querySelector('.ms-asksheet .ms-boxtype'); el && el.focus(); }, 60); }}>Ask {buddyCalled} about your training</button>
      )}
    </div>
  );

  return (
    <div className="fade-in">
      {/* The block's NAME, as the page bar's context. The tab bar already says this is Train. */}
      <PageBar context={running ? block.name : 'Your training'} />
      {/* A session left open that the card below cannot show: one outside the plan. */}
      {resume && (
        <button onClick={() => go('player', { sessionId: openRec.sessionId, blockId: openRec.blockId, logId: openRec.logId, freeform: openRec.freeform })}
          className="w-full text-left px-3 mb-5 flex items-center justify-between gap-3" style={{ background: 'var(--sunk)', minHeight: 60 }}>
          <span className="min-w-0">
            <span className="block text-[15px] truncate" style={{ fontWeight: 600 }}>{resume.name} is still open</span>
            <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{resume.ticked} set{resume.ticked === 1 ? '' : 's'} in, all saved</span>
          </span>
          <span className="shrink-0 text-[15px]" style={{ color: 'var(--link)', fontWeight: 600 }}>Carry on</span>
        </button>
      )}

      {programme || (running && (
        /* ---- THIS WEEK, AS A PAGE OF THE BOOK ---- your dinosaur, the week's sessions, the lifts in the
           one you are on, and one gold button. */
        <div className="lb lb-home">
          <div className="lb-prog">
            <button type="button" onClick={() => setPlan(true)} aria-label={'Programme: ' + block.name + ', week ' + prog.week + ' of ' + block.weeks + '. See the plan'}>
              <b className="block truncate">{block.name}</b><span className="block">Week {prog.week} of {block.weeks} · see the plan</span></button>
            <button type="button" className="lb-switch" aria-label="Switch programme" onClick={() => go('programmes', { from: 'home' })}>Switch</button>
          </div>
          <LogStage buddy={db.buddy} kind="home" says={voice.text} />
          {answers}
          <div className="lb-days" role="tablist" ref={el => { const b = el && el.querySelector('.on'); if (b && b.offsetLeft + b.offsetWidth > el.clientWidth + el.scrollLeft) el.scrollLeft = b.offsetLeft - 16; }} aria-label={'Week ' + tabsWeek}>
            {tabRows.map(x => {
              const on = !!(hero && x.session.id === hero.session.id), nxt = !!(next && x.session.id === next.session.id);
              return <button key={x.session.id} type="button" role="tab" aria-selected={on} className={(on ? 'on' : '') + (x.log && !x.live ? ' full' : '')} onClick={() => open(x)}
                aria-label={short(x.session) + ', ' + (WEEKDAYS_FULL[x.session.dayOfWeek] || 'no day set') + (tabsWeek !== prog.week ? ', week ' + tabsWeek : '') + (x.live ? ', in progress' : x.log ? ', done' : nxt ? ', up next' : '')}>{short(x.session)}</button>;
            })}
          </div>
          <div className="lb-when">
            <span className="min-w-0">
              <b className="block truncate">{!hero ? 'All done' : heroLive ? 'In progress' : heroDone ? (doneNow && doneNow.session.id === hero.session.id ? 'Today' : relativeDay(hero.log.dateISO, today)) : heroLate ? 'Was ' + WEEKDAYS_FULL[hero.session.dayOfWeek] : heroWeek === prog.week && hero.session.dayOfWeek === todayDow ? 'Today' : WEEKDAYS_FULL[hero.session.dayOfWeek] || 'No day set'}</b>
              <span className="block">{!hero ? '' : heroLive || (heroDone && heroDid < heroSets) ? heroDid + ' of ' + heroSets + ' sets. ' : heroDone ? lbMany(heroDid, 'set') + '. ' : lbMany(heroSets, 'set') + ', about ' + sessionMins(hero.session.exercises, t.prefs.restSec) + ' min. '}{tabsWeek !== prog.week && <span className="whitespace-nowrap">Week {tabsWeek} of {block.weeks}</span>}</span>
            </span>
          </div>
          <div className="lb-page">
            {heroCols.map((c, i) => <LogRow key={c.key} no={i + 1} full={!!hero.log && c.of > 0 && c.did >= c.of} name={c.name} plan={c.plan} reps={c.reps}
              label={c.name + ', ' + (c.reps && c.reps.length ? c.plan + ' ' + c.reps.map(x => x.n).join(', ') : c.plan)}
              onClick={() => heroDone ? go('player', { logId: hero.log.id, sessionId: hero.session.id, blockId: block.id, from: 'home', lift: c.key }) : (onResume ? onResume(hero.session, block, { lift: c.key }) : onOpen(hero.session, block))} />)}
          </div>
          <div className="lb-acts" style={{ padding: '0 16px' }}>
            {olderDone ? <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => open(olderDone)}>{heroWeek === prog.week ? 'Last week' : 'The week before'}</button> : <span />}
            {hero && !isNext && next ? <button type="button" className="tl-link" onClick={() => setPick(doneNow ? next.session.id : null)}>{doneNow && hero.session.id === doneNow.session.id ? 'See ' + short(next.session) : 'Back to next'}</button> : null}
            {hero && !heroDone && !heroLive && <button type="button" className="tl-link" onClick={() => onResume ? onResume(hero.session, block, { short: true }) : onOpen(hero.session, block)}>Short on time?</button>}
            {hero && !heroDone && <button type="button" className="tl-link" onClick={() => setChanging(true)}>Change</button>}
          </div>
          <div className="lb-homefoot">
            {!hero ? <Btn kind="ghost" className="w-full" style={{ minHeight: 56 }} onClick={() => setPlan(true)}>See the programme</Btn>
              : heroDone ? <Btn kind="ghost" className="w-full" style={{ minHeight: 56 }} onClick={() => go('player', { logId: hero.log.id, sessionId: hero.session.id, blockId: block.id, from: 'home' })}>Open this page</Btn>
              : <Btn className="lb-go w-full" style={{ minHeight: 64, fontSize: 20 }} onClick={() => (onResume ? onResume(hero.session, block) : onOpen(hero.session, block))}><span className="truncate">{heroLive ? 'Carry on with ' : 'Start '}{short(hero.session)}</span></Btn>}
          </div>
        </div>
      ))}
      {!running && coach && <div className="mb-5"><CoachNote db={db} text={coach.text} items={coach.items} /></div>}

      {block && blockDone && (
        <Card hero className="mb-6"><div className="p-4">
          <div className="text-[13px]" style={{ color: 'var(--good-ink)', fontWeight: 600 }}>Programme finished</div>
          <div className="text-[20px]" style={{ fontWeight: 700 }}>{block.name}</div>
          <p className="text-[15px] mt-1 mb-3" style={{ color: 'var(--muted)' }}>All {block.weeks} weeks are behind you. See what moved, then run it again or pick your next programme below.</p>
          <Btn className="w-full" style={{ minHeight: 52 }} onClick={() => go('review', { blockId: block.id })}>See how it went</Btn>
          {/* A programme with versions runs them in turn: the next emphasis is one tap, the same
              movements, so last block's weights are still there to beat. */}
          {nextUp && onStartProgramme && (
            <button onClick={() => onStartProgramme(nextUp.key, today)} className="tl-opt mt-2">
              <span className="block text-[15px]" style={{ fontWeight: 600, color: 'var(--link)' }}>Next: {nextUp.variant.label}</span>
              <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{(Training.familyOf(nextUp.key) || {}).name}, the next version along. Same movements, so your weights carry over.</span>
            </button>
          )}
        </div></Card>
      )}

      {/* Nothing running: the programmes are the page, as recipes are Cook's. */}
      {!block && (
        <div className="flex items-center gap-3 mb-4">
          <span className="shrink-0" style={{ lineHeight: 0 }}><BuddyAvatar buddy={db.buddy || {}} px={2} /></span>
          <div className="min-w-0">
            <div className="text-[20px] leading-tight" style={{ fontWeight: 700 }}>{t.logs.length ? 'Nothing running right now' : 'Pick a programme'}</div>
            <p className="text-[15px] leading-snug" style={{ color: 'var(--muted)' }}>{t.logs.length ? 'Pick the next one and I will keep the numbers from the last.' : 'Written plans, ready to run. Each one is drawn as its week.'}</p>
          </div>
        </div>
      )}
      {(!block || blockDone) && (
        <>
          {blockDone && <h2 className="text-[17px] mb-3" style={{ fontWeight: 700 }}>Pick your next programme</h2>}
          <ProgrammeGallery db={db} className="mb-4" onStart={onStartProgramme} onCustomise={(key) => onCustomiseProgramme(key)}
            onCommunity={(pub) => go('library', { pub: pub })} onCommunityAll={() => go('library')} />
        </>
      )}

      {/* The ways off, when there is no programme to stand behind. */}
      {!running && <>
      <nav className="tl-ways" aria-label="More in Train">
        <button type="button" onClick={() => go('progress')}>History</button>
        {block && !blockDone ? <button type="button" onClick={() => go('programmes', { from: 'home' })}>Programmes</button> : <button type="button" onClick={() => go('block')}>My training</button>}
        {onFreeform && <button type="button" onClick={onFreeform}>Empty session</button>}
      </nav>
      {onTalk && typeof TabBox === 'function' && (
        <button type="button" className="tl-link w-full" onClick={() => { setAskOpen(true); setTimeout(() => { const el = document.querySelector('.ms-asksheet .ms-boxtype'); el && el.focus(); }, 60); }}>Ask {buddyCalled} about your training</button>
      )}
      </>}

      {askOpen && <Sheet title="Ask about your training" onClose={() => setAskOpen(false)}>
        <div className="ms-asksheet"><TabBox db={db} text="A swap, a sore knee, what to lift next. Ask me anything about your training." mode="ask"
          placeholder="Ask about your training" onTalk={onTalk} /></div>
      </Sheet>}
      {changing && hero && (
        <Sheet title={'Change ' + short(hero.session)} onClose={() => setChanging(false)}>
          <OptionRows onClose={() => setChanging(false)} rows={[
            { label: 'Short on time', sub: 'About ' + sessionMins(hero.session.exercises, t.prefs.restSec) + ' min as planned. Cut it to fit', onClick: () => onResume && onResume(hero.session, block, { short: true }) },
            { label: 'Move to another day', sub: 'This week only. You can also hold it on the map and drag', onClick: () => setMoving(true) },
            mergeable.length >= 2 && { label: 'Merge days', sub: 'Two sessions made into one, for week ' + heroWeek, onClick: () => setMergeOpen({ ids: [] }) },
            { label: 'Change training days', sub: 'For the rest of the programme', onClick: () => go('schedule', { blockId: block.id }) },
            { label: 'See or edit the session', sub: 'Every lift, its order, sets and reps', onClick: () => onOpen(hero.session, block) },
          ]} />
        </Sheet>
      )}
      {moving && hero && (
        <Sheet title={'Move ' + short(hero.session)} onClose={() => setMoving(false)}>
          <OptionRows onClose={() => setMoving(false)} rows={WEEKDAYS_FULL.map((d, i) => {
            const there = plans[heroWeek - 1].filter(x => x.session.dayOfWeek === i && x.session.id !== hero.session.id);
            return { label: d + (heroWeek === prog.week && i === todayDow ? ', today' : ''), on: hero.session.dayOfWeek === i, disabled: hero.session.dayOfWeek === i,
              sub: hero.session.dayOfWeek === i ? 'It is here now' : there.length ? 'Also has ' + there.map(x => short(x.session)).join(' and ') : 'Rest day', onClick: () => moveSessionDay(hero.session.id, String(i)) };
          })} />
        </Sheet>
      )}
      {mergeOpen && mergeWeek != null && (
        <MergeDaysSheet block={block} week={mergeWeek} logs={t.logs} custom={t.custom} today={today}
          restSec={t.prefs.restSec} initial={mergeOpen.ids} onApply={applyMerge} onClose={() => setMergeOpen(null)} />
      )}

      {/* Pricing copy, so it is for people who have not bought yet. */}
      {!isPremium && t.logs.length === 0 && (
        <p className="text-[13px] leading-snug mt-4 text-center" style={{ color: 'var(--muted)' }}>
          Logging and the programmes are free and always will be. The coaching write-ups are the Premium part.
        </p>
      )}
    </div>
  );
}

// "Yesterday" beats a date you have to work out. Past a week, the date is more useful than "9 days ago".
function relativeDay(iso, todayISO) {
  const d = daysBetween(iso, todayISO);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 7) return d + ' days ago';
  // Past a week "9 days ago" stops meaning anything, but a raw 2026-08-02 is worse. A written date
  // is what people actually check against their own memory of the week.
  const dt = new Date(iso + 'T00:00:00Z');
  if (isNaN(dt.getTime())) return iso;
  return dt.getUTCDate() + ' ' + MONTHS[dt.getUTCMonth()];
}

// ---- the session player -----------------------------------------------------------------------
// The in-gym screen, rebuilt around one idea: you are looking at ONE exercise at a time.
//
// The first version was a long scroll of expanded cards. It worked, but a six-movement session was
// an enormous page with no sense of where you were in it, which is exactly the complaint every
// logging app eventually gets. The apps that feel good in a gym either keep rows very dense (Hevy)
// or focus one movement at a time (Gravl). We are a PLAN app, and a plan has an order, so focusing
// is the honest fit. The chip strip along the top is the safety valve: the rack being taken is not
/* BLOCK & SCHEDULE (35-reset). One page for everything about the block that used to be its own
   screen: the weeks, the days you train, coverage, changing it, reviewing it, every block, the
   ready-made programmes and the training settings. Each row opens the screen it always opened. */
function BlockPlace({ db, block, go }) {
  const t = tdb(db);
  const today = Store.todayISO();
  const prog = block ? Training.blockProgress(block, today) : null;
  const done = !block || !prog || prog.done;
  const days = block ? (block.sessions || []).slice().sort((a, b) => a.dayOfWeek - b.dayOfWeek) : [];
  return (
    <div className="fade-in">
      <SubHeader back={() => go('home')} backLabel="Train" title={block && !done ? block.name : 'Programmes'}
        actions={[{ icon: <Icon.help width="24" />, label: 'How it works', onClick: () => go('how') }]} />
      {block && !done && <>
        <div className="text-[13px] mb-4" style={{ color: 'var(--muted)' }}>Week {prog.week} of {block.weeks} · {weekRangeLabel(block.startISO, prog.week)}</div>
        <Section menu title="Schedule" right={{ label: 'Move days', onClick: () => go('schedule', { blockId: block.id }) }}>
          {days.filter((s, i, arr) => arr.findIndex(x => x.name === s.name) === i).map(s => (
            <Row key={s.id} title={s.name.split(' - ')[0]} sub={(s.focus ? s.focus + ' · ' : '') + (s.exercises || []).length + ' exercises · about ' + sessionMins(s.exercises, t.prefs.restSec) + ' min'}
              icon={<span className="text-[13px]" style={{ color: 'var(--text2)', fontWeight: 600 }}>{WEEKDAYS[s.dayOfWeek]}</span>}
              onClick={() => go('preview', { sessionId: s.id, blockId: block.id })} />))}
        </Section>
      </>}
      {block && !done && (
        <Section menu title="This programme">
          {Training.blockSlots(block, t.custom).length > 0 && (() => {
            const ks = Training.blockSlots(block, t.custom);
            return <Row icon={<Icon.sliders width="24" />} title="Your kit"
              sub={(() => { const open = ks.filter(k => !k.answered).length; return open
                ? open + ' of ' + ks.length + ' still to pick, here or at the gym'
                : ks.map(k => k.name + ': ' + Training.slotKit(k.key, k.exerciseId, t.custom).toLowerCase()).slice(0, 2).join(' · ') + (ks.length > 2 ? ' · +' + (ks.length - 2) : ''); })()}
              onClick={() => go('kit', { blockId: block.id })} />;
          })()}
          <Row icon={<Icon.grid width="24" />} title="Muscle coverage" sub="Sets per muscle this week" onClick={() => go('coverage', { blockId: block.id, from: 'block' })} />
          <Row icon={<Icon.trophy width="24" />} title="Review this programme" sub="How it went, and what comes next" onClick={() => go('review', { blockId: block.id, from: 'block' })} />
        </Section>
      )}
      <Section menu title="Start one">
        {block && done && <Row icon={<Icon.trophy width="24" />} title="Review this programme" sub="How it went, and what comes next" onClick={() => go('review', { blockId: block.id, from: 'block' })} />}
        <Row icon={<Icon.plus width="24" />} title="Pick a programme" sub={Training.PROGRAMMES.length + ' written plans, ready to run'} onClick={() => go('programmes', { from: 'block' })} />
      </Section>
      <Section menu title="More">
        <Row icon={<Icon.book width="24" />} title="Community programmes" sub="What other members are running" onClick={() => go('library')} />
        <Row icon={<Icon.history width="24" />} title="Saved programmes" sub={(t.blocks || []).length + ' saved'} onClick={() => go('blocks')} />
        <Row icon={<Icon.book width="24" />} title="Bring your history" sub="From Strong, Hevy or FitNotes" onClick={() => go('import')} />
        <Row icon={<Icon.sliders width="24" />} title="Training settings" sub={(t.prefs.units || 'kg') + ' · rest timer · reps in reserve'} onClick={() => go('settings')} />
      </Section>
    </div>
  );
}

/* Chompers' note on Train (round 11): one line with the dino beside it, and its answers as quiet text
   buttons, the first in link colour. It sits inside the session card, so it reads as part of the
   session rather than a box on top of the page. */
function CoachNote({ db, text, items }) {
  const buddy = db.buddy || {};
  return (<div className="ms-coach">
    <span className="shrink-0" aria-hidden="true" style={{ lineHeight: 0 }}><BuddyAvatar buddy={buddy} px={1.1} /></span>
    <div className="min-w-0 flex-1">
      <div data-voice data-buddy className="text-[14px] leading-snug">{text}</div>
      {items && items.length > 0 && <div className="ms-coach-acts">{items.map((it, i) => (
        <button key={it.key} type="button" onClick={it.onClick} className="ms-coach-a" style={{ color: i ? 'var(--muted)' : 'var(--link)' }}>{it.label}{i ? '' : ' \u203a'}</button>))}</div>}
    </div>
  </div>);
}
