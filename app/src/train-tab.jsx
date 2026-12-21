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
  function startSession(session, blk) {
    const gyms = gymsOf(db);
    if (gyms.length > 1) {
      setPendingStart({ sessionId: session ? session.id : null, blockId: blk ? blk.id : null });
      return;
    }
    go('player', { sessionId: session ? session.id : null, blockId: blk ? blk.id : null });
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
    trainUpdate(update, (tr) => {
      tr.blocks.forEach(b => { if (!b.archived) b.archived = true; });
      tr.blocks.push(blk);
    });
    afterStart(blk);
  }
  // The questions a new programme still has, in order: the kit its general lines leave open, then
  // the days. A programme with no slots goes straight to the days, as it always has.
  function afterStart(blk) {
    // Any programme with kit lines shows them, picked or not: a re-run arrives with last time's
    // picks filled in, to keep with one tap or change.
    if (blk && Training.blockSlots(blk).length) go('kit', { blockId: blk.id, fresh: true });
    else go('schedule', { blockId: blk.id, fresh: true });
  }
  function startProgramme(key, startISO) {
    startBlock(Training.programmeBlock(key, { custom: t.custom, startISO: startISO, kit: t.prefs.kit, gym: currentGym(db) }));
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
      sessionId={screen.sessionId} blockId={screen.blockId} freeform={screen.freeform} openLogId={screen.logId}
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
    return page(<ProgrammesScreen db={db} onBack={() => go(screen.from || 'home')}
      onStart={startProgramme} onCustomise={(key) => customiseProgramme(key, screen.from)}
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
    return page(<TrainProgress db={db} onBack={() => go('home')} go={go} onTab={(v) => go(v === 'lifts' ? 'progress' : 'history')}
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

// A week of training at a glance: seven squares, the training days filled with what they train.
function WeekStrip({ days }) {
  const by = {};
  days.forEach(d => { by[d.dayOfWeek] = d; });
  return (
    <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(7, 1fr)' }} aria-hidden="true">
      {WEEK_LETTERS.map((l, i) => {
        const d = by[i];
        return (
          <div key={i} className="flex flex-col items-center gap-1">
            <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{l}</span>
            {/* The Seg's "selected" fill, not gold: gold is the screen's one primary action
                (DESIGN.md, Colour), and a card sits right next to the Start button. */}
            <span className="pf w-full flex items-center justify-center text-[11px]" style={{
              height: 24,
              background: d ? 'var(--seg-on)' : 'var(--sunk)',
              color: d ? 'var(--seg-on-text)' : 'transparent',
            }}>{d ? (DAY_KIND_SHORT[d.kind] || d.name.slice(0, 2).toUpperCase()) : '·'}</span>
          </div>
        );
      })}
    </div>
  );
}

function ProgrammeTile({ entry, onOpen }) {
  const p = entry.show;
  const fam = entry.family;
  const sets = entry.variants.map(v => v.sets);
  const lo = Math.min(...sets), hi = Math.max(...sets);
  return (
    <button onClick={onOpen} className="pixel-box text-left w-full p-3 flex flex-col gap-2.5 active:opacity-95" style={{ background: 'var(--card)' }}>
      <WeekStrip days={p.days} />
      {/* Its name, what kind of plan it is, and whose it is - the name now says something, so it
          leads again, with the split right under it so nobody has to open a card to find out. */}
      <div className="min-w-0">
        <div className="text-[15px] leading-tight" style={{ fontWeight: 700 }}>{fam ? fam.name : p.name}</div>
        <div className="text-[13px] mt-0.5 leading-tight" style={{ color: 'var(--text2)' }}>{fam ? fam.type : p.type}</div>
        <div className="text-[12px] mt-1 truncate" style={{ color: 'var(--link)', fontWeight: 600 }}>{programmeBy(fam || p)}</div>
      </div>
      <div className="text-[12px] tnum mt-auto" style={{ color: 'var(--muted)' }}>
        {p.daysPerWeek} days · {lo === hi ? lo : lo + '-' + hi} sets/wk
      </div>
      {/* A family is one card: the versions are named here so nobody has to open it to know they
          exist, and picked inside. */}
      {fam && (
        <div className="text-[12px] leading-snug" style={{ color: 'var(--text2)', fontWeight: 600 }}>
          {entry.variants.length} versions: {entry.variants.map(v => v.variant.short.toLowerCase()).join(', ')}
        </div>
      )}
    </button>
  );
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
      mins: sessionMins(d.exercises),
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
function ProgrammePreview({ entry, initial, why, onStart, onClose, kit, custom }) {
  const fam = entry.family;
  const [pick, setPick] = useState(initial || entry.variants[0].key);
  const p = entry.variants.filter(v => v.key === pick)[0] || entry.variants[0];
  const diff = useMemo(() => fam ? Training.variantDiff(p.key) : {}, [fam, p.key]);
  const mins = Math.round(p.days.reduce((a, d) => a + d.mins, 0) / Math.max(1, p.days.length));
  return (
    <Sheet title={fam ? fam.name : p.name} onClose={onClose} wide z={85}>
      <div className="text-[13px] -mt-3"><span style={{ color: 'var(--text2)', fontWeight: 600 }}>{p.type}</span> <span style={{ color: 'var(--link)', fontWeight: 600 }}>· {programmeBy(p)} · a Macrosaurus pick</span></div>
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
      <WeekStrip days={p.days} />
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
      {/* Pinned to the foot of the sheet: the week is long, and the one thing to do with it should
          never be a scroll away. */}
      <div className="sticky bottom-0 -mx-4 px-4 pt-3 pb-1 flex flex-col gap-1.5" style={{ background: 'var(--card)', boxShadow: '0 -2px 0 0 var(--border)' }}>
        <Btn className="w-full" onClick={() => onStart(p.key)}>{fam ? 'Start ' + p.variant.label : 'Start this programme'}</Btn>
        <div className="text-[13px] text-center leading-snug" style={{ color: 'var(--muted)' }}>
          {Training.programmeHasSlots(p.key) ? 'Three quick questions: when, your kit, and which days.' : 'Two quick questions: when, and which days.'}
        </div>
      </div>
    </Sheet>
  );
}

/* Starting one, in a single question. The builder used to stand between the preview and the first
   session: a 2,400px page of name, date, priority muscle, volume panels, open slots, day count and
   sharing, for a plan whose whole point is that somebody already wrote it. TrainHeroic asks one thing
   - when - and so does this. Which DAYS comes next, on the page built for it, and everything else is
   one tap away behind "Customise first" for the people who want it. */
function nextMondayISO(todayISO) {
  const d = new Date(todayISO + 'T00:00:00Z');
  const dow = (d.getUTCDay() + 6) % 7;            // Monday-first, like every dayOfWeek here
  return new Date(d.getTime() + ((7 - dow) % 7 || 7) * 86400000).toISOString().slice(0, 10);
}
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
function ProgrammeGallery({ db, onStart, onCustomise, onCommunity, onCommunityAll, className }) {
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
  const [open, setOpen] = useState(null);
  const [starting, setStarting] = useState(null);
  if (!list.length) return null;
  const pills = programmeFilters(list);
  const needle = q.trim().toLowerCase();
  const shown = entries.filter(e => entryMatches(e, pick, needle));
  const openE = open ? entries.filter(e => e.id === open)[0] : null;
  // A family opens on the version that fits what we know about you, and says why.
  const sug = openE && openE.family ? Training.suggestVariant(openE.id, { blocks: t.blocks, custom: t.custom }) : null;
  const startP = starting ? list.filter(p => p.key === starting)[0] : null;
  const startName = startP ? (startP.family && openE && openE.family ? openE.family.name + ' · ' + startP.variant.label : startP.name) : '';
  return (
    <div className={className}>
      <label className="flex items-center gap-2 pl-3 pr-1 field-focus mb-3" style={{ minHeight: 52, margin: 2 }}>
        <span style={{ color: 'var(--muted)' }}><Icon.search width="24" /></span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search programmes, splits or authors"
          aria-label="Search programmes" className="flex-1 min-w-0 bg-transparent outline-none text-[15px]" style={{ minHeight: 44 }} />
      </label>
      {pills.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {pills.map(([k, l]) => <button key={k} onClick={() => setPick(k)} aria-pressed={pick === k} className={'ms-chip' + (pick === k ? ' on' : '')}>{l}</button>)}
        </div>
      )}
      <Section title="Macrosaurus picks" right="Checked line by line" className="!mb-4">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 pt-3">
          {shown.map(e => <ProgrammeTile key={e.id} entry={e} onOpen={() => setOpen(e.id)} />)}
        </div>
        {!shown.length && <div className="text-[13px] py-3" style={{ color: 'var(--muted)' }}>None of ours match. Try All, or another word.</div>}
      </Section>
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
      {openE && !starting && <ProgrammePreview key={openE.id} entry={openE} initial={sug ? sug.key : null} why={openE.family ? suggestionWhy(sug, openE.family) : null}
        kit={t.prefs.kit} custom={t.custom} onClose={() => setOpen(null)} onStart={(key) => setStarting(key)} />}
      {startP && openE && (
        <StartProgrammeSheet db={db} name={startName} by={programmeBy(startP)} onClose={() => setStarting(null)} kitFirst={Training.programmeHasSlots(startP.key)}
          onStart={(iso) => { const key = startP.key; setStarting(null); setOpen(null); onStart(key, iso); }}
          onCustomise={() => { const key = startP.key; setStarting(null); setOpen(null); onCustomise(key); }} />
      )}
    </div>
  );
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return parts.length ? (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase() : '··';
}

// The gallery as a page, for the routes that are not the tab's home.
function ProgrammesScreen({ db, onBack, onStart, onCustomise, onCommunity, onCommunityAll }) {
  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Back" title="Pick a programme" />
      <div className="text-[13px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
        Written plans, ready to run. Tap one to see the whole week.
      </div>
      <ProgrammeGallery db={db} onStart={onStart} onCustomise={onCustomise} onCommunity={onCommunity} onCommunityAll={onCommunityAll} className="mb-4" />
    </div>
  );
}

/* Merge days: pick the sessions, see what one session made of them looks like, apply it to this
   week only. Everything shown here is Training.mergePlan, which is also exactly what mergeSessions
   applies, so the preview cannot promise a session the button does not build. */
function MergeDaysSheet({ block, week, logs, custom, today, restSec, initial, onApply, onClose }) {
  const open = Training.weekSessions(block, week).filter(s => !(logs || []).some(l => l && l.sessionId === s.id));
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
  /* ---- the week you are LOOKING at, which is not always the week you are IN ----
     `null` means "follow the block", so the card opens on the current week every time and only
     stays somewhere else while you are deliberately reading ahead.

     Reading a future week used to mean the block BUILDER - three taps away, past the start-date
     field and the volume editors, on a screen that edits the whole four-week programme rather than
     answering "what is on Thursday". SessionPreview was built to be that answer and has always
     accepted any session of any block; nothing ever handed it a day outside this week.

     TrainHeroic's athletes ask for the opposite of a day-by-day calendar - "show what week I am on"
     and "the whole week at once" - which is the shape this card already had. So this adds the one
     thing it was missing, a way to MOVE between weeks, and changes nothing about how a week reads. */
  const [weekAt, setWeekAt] = useState(null);
  const [weekPick, setWeekPick] = useState(false);
  const shownWeek = block && prog ? (weekAt || prog.week) : 1;
  const viewingAhead = !!(block && prog && shownWeek !== prog.week);
  // A week that has not happened yet has nothing to REPORT, only something to show. A past week you
  // are looking back at does, so the two are not the same case.
  const shownWeekPlan = viewingAhead ? weekPlan(block, shownWeek, t.logs) : thisWeek;
  const doneShown = shownWeekPlan.filter(x => x.log && !x.live).length;
  /* Move a session to another day by dropping it there. THIS week only - every week carries its own
     copy of the session, so next Thursday is not touched - which is the same thing the "move" on a
     session's own screen does, and what somebody means when the gym is shut. A session with anything
     logged against it is a record and stays put. */
  function moveSessionDay(sessionId, key) {
    const dow = +key;
    const row = shownWeekPlan.filter(x => x.session.id === sessionId)[0];
    if (!row || !(dow >= 0 && dow <= 6) || row.session.dayOfWeek === dow) return;
    const was = row.session.dayOfWeek;
    const apply = (to) => trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === block.id)[0];
      const s = b && (b.sessions || []).filter(x => x.id === sessionId)[0];
      if (s) Training.setSessionDay(s, to);
    });
    apply(dow);
    if (showToast) showToast(row.session.name.split(' - ')[0] + ' moved to ' + WEEKDAYS_FULL[dow] + ' this week.', 'Undo', () => apply(was));
  }
  const zone = useDragToZone({
    onDrop: moveSessionDay,
    canDrag: (id) => { const r = shownWeekPlan.filter(x => x.session.id === id)[0]; return !!r && !r.log; },
    label: (id) => { const r = shownWeekPlan.filter(x => x.session.id === id)[0]; return r ? r.session.name.split(' - ')[0] : ''; },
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
  const restDays = block && prog && !blockDone ? Training.restDaysOfWeek(block, prog.week) : [];
  // The block's weeks, for the ladder at the top. Memoised for the same reason the spine was: it
  // walks every week against every log and only changes when the store does.
  const weeks = useMemo(() => (block ? Training.blockWeeks(block, t.logs, today) : []), [block, t.logs, today]);
  const weeksDone = weeks.reduce((a, w) => a + w.done, 0);
  const weeksTotal = weeks.reduce((a, w) => a + w.total, 0);
  const [whyEmpty, setWhyEmpty] = useState(false);
  const [askOpen, setAskOpen] = useState(false);   // "Ask Chompers", from the More list (round 11)
  /* ---- merging days: fewer gym days this week than the plan has ----
     Two or more of the week's unlogged sessions become one, for THAT week only (Training.mergeSessions).
     `mergeOpen` is the sheet, holding the ids it opens with: the best suggestion when the nudge opened
     it, nothing when the footer did. */
  const [mergeOpen, setMergeOpen] = useState(null);
  const mergeWeek = block && prog && !blockDone ? shownWeek : null;
  const mergeable = mergeWeek != null ? shownWeekPlan.filter(x => !x.log) : [];
  const overbooked = !!(block && prog && !viewingAhead && Training.weekOverbooked(block, t.logs, today));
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
  const resumeCovered = !!(block && !blockDone && live && !viewingAhead);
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

  /* CHOMPERS ON TRAIN (design 48, round 11). Today's one decision, as one line inside the session
     card: a session whose day has passed this week, still unlogged ("do it today?"), or the coach's
     line (a stalled lift: swap it or keep it). No box on top of the page; asking lives in More. */
  const coach = seeds.length || resume ? null : (() => {
        const late = block && prog && !blockDone && !viewingAhead && !live
          ? thisWeek.filter(x => !x.log && x.session.dayOfWeek < todayDow && restDays.indexOf(todayDow) < 0)[0] : null;
        const nm = late ? late.session.name.split(' - ')[0] : null;
        const ta0 = late ? null : Game.trainingAsk(Training.trainingSummary(db.training, today), new Date().getHours());
        // "Keep it this block" is a full answer: that lift's stall isn't raised again in this block.
        const kept = (t.prefs.stallKept || []);
        const ta = ta0 && ta0.kind === 'stalled' && block && kept.indexOf(block.id + ':' + ta0.lift) >= 0 ? null : ta0;
        const line = late ? nm + ' was ' + WEEKDAYS_FULL[late.session.dayOfWeek] + '. Do it today instead?'
          : !ta ? null
          : ta.kind === 'week_done' ? 'Week ' + ta.week + ' of ' + ta.weeks + ' done, every session of it.'
          : ta.kind === 'trained_today' ? 'Session in. ' + (ta.sessionsLast7 >= 3 ? ta.sessionsLast7 + ' this week.' : 'Protein next.')
          : ta.kind === 'block_finished' ? '"' + ta.name + '" is finished. See what moved before you build the next one.'
          : ta.kind === 'lapsed' ? ta.days + ' days since your last session. The block is where you left it.'
          : ta.kind === 'stalled' ? ta.lift + ' hasn\u2019t moved in a month. Swapping the exercise usually helps more than pushing.'
          : null;
        const stallItems = ta && ta.kind === 'stalled' && block ? [
          { key: 'swap', label: 'Swap ' + ta.lift, onClick: () => go('builder', { blockId: block.id, from: 'home' }) },
          { key: 'keep', label: 'Keep it', onClick: () => trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { stallKept: (tr.prefs.stallKept || []).concat([block.id + ':' + ta.lift]) }); }) },
        ] : null;
        const items = stallItems || (late ? [
          { key: 'move', label: 'Move it to today', onClick: () => moveSessionDay(late.session.id, String(todayDow)) },
          { key: 'keep', label: 'Leave it', onClick: () => trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { lateAsked: (tr.prefs.lateAsked || []).concat([today + ':' + late.session.id]) }); }) },
        ] : null);
        const asked = late && (t.prefs.lateAsked || []).indexOf(today + ':' + late.session.id) >= 0;
        // Training is logged in the session player, never typed: this box only decides and answers.
        if (asked || !line) return null;
        return { text: line, items };
  })();
  const coachInCard = !!(coach && block && !blockDone && !viewingAhead && next);

  return (
    <div className="fade-in">
      {/* The block's NAME only, as the page bar's context. The ladder's own title bar says which week,
          an inch below, and the two together read as the page saying it twice. No "Train" title:
          the tab bar already says where you are (design-plans/34-overhaul/01). */}
      <PageBar context={block && !blockDone ? block.name : 'Your training'} />
      {seeds.length > 0 && (() => {
        const nm = (id) => (Training.byId(id, t.custom) || {}).name || id;
        const first = seeds[0];
        const dismiss = () => trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { sawGymSeed: true }); });
        return (
          <BuddySays db={db}>
            {'You keep swapping ' + nm(first.from) + ' for ' + nm(first.to) + (seeds.length > 1 ? ' (and ' + (seeds.length - 1) + ' more like it)' : '') + '. Remember ' + (seeds.length > 1 ? 'those' : 'that') + ' for ' + homeGym.name + '?'}
            <div className="flex gap-2 mt-3">
              <Btn onClick={() => {
                seeds.forEach(p => rememberAtGym(update, homeGym.id, p.from, p.to));
                dismiss();
                showToast && showToast('Remembered at ' + homeGym.name + '. Change it any time in Training settings.');
              }}>Yes, remember</Btn>
              <Btn kind="ghost" onClick={dismiss}>Not now</Btn>
            </div>
          </BuddySays>
        );
      })()}

      {/* Chompers' note, when it has nowhere better to sit: no session card on the page. A quiet line,
          never a box (round 11). */}
      {coach && !coachInCard && <div className="mb-5"><CoachNote db={db} text={coach.text} items={coach.items} /></div>}

      {/* A session left open, on the screens where nothing else says so. Same shape as the draft
          card further down - a thing in progress, what state it is in, and the way back into it -
          because that is the same promise-to-yourself object. */}
      {resume && (
        <button onClick={() => go('player', { sessionId: openRec.sessionId, blockId: openRec.blockId, logId: openRec.logId, freeform: openRec.freeform })}
          className="pixel-box w-full text-left p-4 mb-4 flex items-center justify-between gap-3"
          style={{ background: 'color-mix(in srgb, var(--accent) 12%, var(--card))' }}>
          <span className="min-w-0">
            <span className="pf text-[11px] uppercase block" style={{ color: 'var(--accent-ink)', letterSpacing: '0.1em' }}>Still open</span>
            <span className="block text-[13px] font-semibold mt-1 truncate">{resume.name}</span>
            <span className="block text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>
              {resume.ticked} set{resume.ticked === 1 ? '' : 's'} in, all saved
            </span>
          </span>
          <span className="pf text-[11px] uppercase shrink-0" style={{ color: 'var(--accent-ink)' }}>carry on ›</span>
        </button>
      )}

      {/* ---- HOW FAR THROUGH THE BLOCK ----
          The spine that used to sit here drew every block you had ever run: months of history on the
          screen you open to decide the next hour, which is why nobody could tell what it was for.
          This answers a question you DO have here - how far into this block am I, and how much is
          left - and it earns its place against the week card below by showing what that one cannot:
          where this week sits among the others.

          Countable cells, never a smooth bar. That is the house rule for every meter in the app, and
          it is most of why the spine failed: proportional-width blocks read as a chart to parse
          rather than a quantity to count. Here you can see at a glance that week one is complete,
          that you are three of four into week two, and that two weeks are untouched.

          The arithmetic is `Training.blockWeeks`, shared with `blockSpine`, so there is one
          definition of a finished week rather than two that drift. */}

      {/* The block spine used to sit here: every block you had run, drawn end to end. It went
          because Olly could not tell what it was for, which is the only verdict that matters on an
          object whose entire job is to be understood at a glance. It answered "what have I done
          over months" on the screen people open to answer "what do I do in the next hour", and it
          spent the most valuable strip on the page doing it.

          What it carried that was worth keeping moved: the block's name and week are the page's
          kicker now, and Blocks is a labelled button again. `Training.blockSpine` stays in the
          engine, tested, for whatever wants a history of blocks later - the Blocks screen is the
          obvious home, since that is where the question is actually asked. */}

      {/* ---- the block ---- */}
      {block && !blockDone && (<>

        {/* ---- WHAT TO DO NOW ----
            One card, one action, at the top of the work rather than at the bottom of a panel that
            first walked you through the week's arithmetic. While you are reading a week you are not
            in, it steps aside entirely: offering this week's session off week three's page is the
            app answering a question nobody asked. */}
        {!viewingAhead && next && (
          <Card hero className="mb-6">
            <div className="p-4">
              <div className="flex items-baseline justify-between gap-2 text-[13px]" style={{ fontWeight: 600 }}><span style={{ color: 'var(--link)' }}>{live ? 'In progress' : 'Next'}{WEEKDAYS_FULL[next.session.dayOfWeek] ? ' · ' + WEEKDAYS_FULL[next.session.dayOfWeek] : ''}</span><span className="tnum" style={{ color: 'var(--muted)', fontWeight: 400 }}>about {sessionMins(next.session.exercises, t.prefs.restSec)} min</span></div>
              <button onClick={() => onOpen(next.session, block)} className="block text-left text-[24px] leading-tight mt-1" style={{ fontWeight: 700, minHeight: 44 }} aria-label={'Open ' + next.session.name.split(' - ')[0]}>{next.session.name.split(' - ')[0]}</button>
              {next.session.focus && <div className="text-[15px] -mt-0.5 mb-1" style={{ color: 'var(--text2)', fontWeight: 600 }}>{next.session.focus}</div>}
              <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
                {live
                  ? (() => {
                    const ticked = (live.log.sets || []).filter(x => x.done && (x.type || 'work') !== 'warmup').length;
                    const planned = (next.session.exercises || []).reduce((a, e) => a + (e.target.sets || 0), 0);
                    return 'You are ' + ticked + ' set' + (ticked === 1 ? '' : 's') + ' into this one'
                      + (planned ? ' of ' + planned : '') + '. Everything you ticked is saved.';
                  })()
                  : (() => {
                    const items = (next.session.exercises || []).slice().sort((a, b) => a.order - b.order);
                    if (!items.length) return (next.session.exercises || []).length + ' movements';
                    const style = Training.styleOf(block.style);
                    const lead = items[0];
                    const leadEx = Training.byId(Training.stationFor(block, lead, homeGym, t.custom).id, t.custom);
                    const effort = style.toFailure
                      ? ((lead.target.rirLast == null ? lead.target.rir : lead.target.rirLast) > 0
                        ? 'stopping short this week'
                        : (lead.target.rir > 0 ? 'last set to failure' : 'to failure'))
                      : lead.target.rir + ' RIR';
                    const leadSlot = Training.lineSlot(block, lead);
                    const leadName = leadSlot && !leadSlot.answered && Training.slotOf(leadSlot.key) ? Training.slotOf(leadSlot.key).name : Training.lineTitle(block, lead, t.custom, leadEx ? leadEx.id : null);
                    return 'Opens with ' + leadName + ' '
                      + Training.setsLabel(lead.target) + '×' + Training.repLabel(lead.target) + ' · ' + effort
                      + (items.length > 1 ? ', then ' + (items.length - 1) + ' more.' : '.');
                  })()}
              </div>
              {coachInCard && <div className="ms-coach-in"><CoachNote db={db} text={coach.text} items={coach.items} /></div>}
              <button onClick={() => (onResume ? onResume(next.session, block) : onOpen(next.session, block))}
                className="pixel-btn w-full mt-4 text-[15px] flex items-center justify-center gap-2" style={{ minHeight: 48, fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)' }}>
                <Icon.play width="16" /> {live ? 'Carry on with ' : 'Start '}{next.session.name.split(' - ')[0]}
              </button>
            </div>
          </Card>
        )}
        {!viewingAhead && !next && (
          <Card className="p-4 mb-4" style={{ background: 'color-mix(in srgb, var(--good) 12%, var(--surface2))' }}>
            <div className="text-[12.5px] text-center" style={{ color: 'var(--good-ink)' }}>
              Week {prog.week} done. That is the whole week, in the bag.
            </div>
          </Card>
        )}

        {/* WHERE THIS WEEK SITS IN THE BLOCK. Under the hero, not over it (DESIGN.md Page rules 1:
            the hero comes first): the next hour matters more than the block's arithmetic. */}
        {weeks.length > 1 && (
          <div className="mb-6">
            <div className="flex items-baseline justify-between text-[13px] mb-2"><span style={{ fontWeight: 600 }}>Week {prog.week} of {block.weeks}</span><span className="tnum" style={{ color: 'var(--muted)' }}>{weeksDone} of {weeksTotal} sessions</span></div>
            <PipMeter value={weeksDone} target={Math.max(1, weeksTotal)} scale={1} cells={Math.max(4, Math.min(24, weeksTotal))} color="var(--weight)" small overIsFine />
          </div>
        )}

        {/* ---- THE WEEK, AS SEVEN DAYS ----
            Every day of the week, training and rest alike, drawn rather than described. The old card
            listed the four sessions and then said "Rest on Fri and Sat and Sun" underneath in prose -
            a sentence spending a line to describe the three gaps that were already visible the moment
            the week had a shape. Seven columns and the rest days draw themselves.

            The head is the week PICKER. Reading ahead used to open a disclosure inside the card; it
            is the same list, hung off the one control on this card that was already naming the week. */}
        <Card className="p-0 mb-4 overflow-hidden">
          {/* Only a control where there is somewhere to go. On a one-week block the head was still a
              full-width button that toggled a panel guarded on `block.weeks > 1`, so it did nothing
              at all - and told assistive tech it had expanded a region that never opened. */}
          {block.weeks > 1 ? (
            <button onClick={() => setWeekPick(!weekPick)} className="w-full" aria-label="Choose which week to look at"
              aria-expanded={weekPick}>
              <CardHead title={viewingAhead ? 'Week ' + shownWeek : 'This week'}
                right={weekRangeLabel(block.startISO, shownWeek) + '  ›'} />
            </button>
          ) : (
            <CardHead title="This week" right={weekRangeLabel(block.startISO, shownWeek)} />
          )}
          {weekPick && block.weeks > 1 && (
            <div className="p-2.5 flex flex-col gap-1.5" style={{ borderBottom: '2px solid var(--border)', background: 'var(--surface2)' }}>
              {Array.from({ length: block.weeks }, (_, i) => i + 1).map(w => (
                <button key={w} onClick={() => { setWeekAt(w === prog.week ? null : w); setWeekPick(false); }}
                  className="w-full p-2.5 flex items-center justify-between gap-2 text-left"
                  style={{ border: '2px solid var(--border)', background: w === shownWeek ? 'color-mix(in srgb, var(--accent) 16%, var(--card))' : 'var(--card)' }}>
                  <span className="pf text-[11px] uppercase" style={{ color: w === shownWeek ? 'var(--accent-ink)' : 'var(--text2)', letterSpacing: '0.1em' }}>
                    Week {w}{w === prog.week ? ' · now' : ''}
                  </span>
                  <span className="text-[11px]" style={{ color: Training.weekSessions(block, w).some(x => x.deload) ? 'var(--warn)' : 'var(--muted)' }}>
                    {Training.weekSessions(block, w).some(x => x.deload) ? 'deload' : weekRangeLabel(block.startISO, w)}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="grid" style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
            {Array.from({ length: 7 }, (_, dow) => {
              // EVERY session on this day, not the first one. Taking `[0]` made the second session
              // of a double day invisible and untappable - and two-a-days are a state this app now
              // deliberately supports, since the schedule screen allows two sessions on one weekday
              // and warns rather than blocks. The count under the strip reads the FULL plan, so the
              // footer said "1 session left this week" over a strip showing nothing left to do.
              const onDay = shownWeekPlan.filter(x => x.session.dayOfWeek === dow);
              const slot = onDay[0];
              const extra = onDay.length - 1;
              const isToday = !viewingAhead && dow === todayDow;
              const done = !!(slot && slot.log && !slot.live);
              const inPlay = !!(slot && slot.live);
              const isNext = !!(slot && !viewingAhead && next && slot.session.id === next.session.id);
              const cell = (
                <>
                  <span className="pf text-[11px] uppercase block" style={{ letterSpacing: '0.06em', color: isToday ? 'var(--accent-ink)' : 'var(--muted2)' }}>
                    {(WEEKDAYS[dow] || '')[0]}
                  </span>
                  <span className="block mx-auto mt-1.5 flex items-center justify-center" style={{
                    width: 22, height: 22,
                    border: '2px solid ' + (done ? 'var(--good)' : inPlay || isNext ? 'var(--accent)' : slot ? 'var(--border)' : '#cfc8ba'),
                    background: done ? 'var(--good)' : inPlay || isNext ? 'var(--accent)' : 'transparent',
                    color: 'var(--card)',
                  }}>
                    {done ? <Tick size={12} /> : inPlay ? <span className="pf text-[11px]" style={{ color: 'var(--on-accent)' }}>&hellip;</span> : null}
                  </span>
                  <span className="block text-[11px] mt-1.5 truncate" style={{ lineHeight: 1.2, color: done ? 'var(--good-ink)' : slot ? (inPlay || isNext ? 'var(--accent-ink)' : 'var(--text2)') : 'var(--muted2)' }}>
                    {slot ? slot.session.name.split(' - ')[0] : 'Rest'}
                  </span>
                  {extra > 0 && (
                    <span className="block pf text-[11px] mt-0.5" style={{ color: 'var(--accent-ink)' }}>+{extra}</span>
                  )}
                </>
              );
              const hot = zone.dragging != null && zone.over === String(dow);
              const style = {
                borderRight: dow < 6 ? '2px solid var(--border)' : 'none',
                padding: '9px 2px', textAlign: 'center', minHeight: 74,
                background: hot ? 'color-mix(in srgb, var(--accent) 30%, var(--card))'
                  : done ? 'color-mix(in srgb, var(--good) 12%, var(--surface2))'
                  : inPlay || isNext ? 'color-mix(in srgb, var(--accent) 14%, var(--surface2))' : 'var(--card)',
                // The held session leaves its column looking held, not deleted.
                opacity: slot && zone.dragging === slot.session.id ? 0.5 : 1,
              };
              const drop = zone.zoneProps(dow);
              const grab = slot ? zone.cellProps(slot.session.id, String(dow)) : null;
              // A rest day is not a control. It was never one before either, and giving it a target
              // that does nothing is worse than leaving it plainly inert.
              return slot ? (
                <button key={dow} style={Object.assign({}, style, grab.style)} {...drop} onPointerDown={grab.onPointerDown}
                  aria-label={slot.session.name.split(' - ')[0] + ', ' + (WEEKDAYS_FULL[dow] || '')
                    + (done ? ', done' : inPlay ? ', in progress' : isNext ? ', up next' : '')}
                  onClick={() => { if (zone.justDropped()) return; return inPlay && onResume ? onResume(slot.session, block) : onOpen(slot.session, block); }}>
                  {cell}
                </button>
              ) : (
                // A rest day is not a control, but it still has to say which day it is: the column
                // header is a single letter, and "T" is Tuesday and Thursday alike to anything that
                // cannot see the order.
                <div key={dow} style={style} {...drop} role="note" aria-label={(WEEKDAYS_FULL[dow] || '') + ', rest day'}>{cell}</div>
              );
            })}
          </div>
          {zone.ghostNode}
          {/* Short on days. Only when the week plainly cannot fit otherwise - more sessions left than
              days left - and only with a merge worth offering. The footer's "Merge days" is there
              the rest of the time. */}
          {overbooked && mergeTop && (
            <div className="px-3 py-2.5 flex items-center justify-between gap-3" style={{ borderTop: '2px solid var(--border)', background: 'color-mix(in srgb, var(--accent) 10%, var(--surface2))' }}>
              <span className="text-[12px] leading-snug min-w-0">
                Short on days? Merge {mergeTop.name} into one session
                {mergeTop.plan.ref ? ' the size of your ' + mergeTop.plan.ref.name + ' day' : ''}.
              </span>
              <button onClick={() => setMergeOpen({ ids: mergeTop.ids })} className="hit shrink-0 text-[12px]" style={{ color: 'var(--link)', fontWeight: 600 }}>
                Show me
              </button>
            </div>
          )}
          {/* A merge is a one-off, and it says so, with the way back next to it. */}
          {shownWeekPlan.filter(x => x.session.merged).map(({ session, log }) => (
            <div key={session.id} className="px-3 py-2 flex items-center justify-between gap-3 text-[12px]" style={{ borderTop: '2px solid var(--border)' }}>
              <span className="min-w-0 leading-snug" style={{ color: 'var(--muted)' }}>
                {session.name} merged for this week. Next week is back to normal.
              </span>
              {!log && (
                <button onClick={() => splitMerge(session)} className="hit shrink-0" style={{ color: 'var(--link)' }}>Split back</button>
              )}
            </div>
          ))}
          {viewingAhead && shownWeekPlan.some(x => !x.log) && (
            <div className="text-[11px] px-3 pb-2 leading-snug" style={{ color: 'var(--muted2)' }}>
              Hold a session and drag it to another day to move it, this week only.
            </div>
          )}
          {/* ONE FOOTER, not two (design-plans/34-overhaul/05). How much of the week is left, and the
              way to change which days it falls on, used to be two ruled bands for one thought. */}
          {!viewingAhead && (
            <div className="flex items-center justify-between gap-3 text-[12px] px-3 py-2.5" style={{ borderTop: '2px solid var(--border)' }}>
              <span className="min-w-0" style={{ color: 'var(--muted)', textWrap: 'pretty' }}>
                {doneShown >= shownWeekPlan.length
                  ? 'That is the whole week done.'
                  : (shownWeekPlan.length - doneShown) + ' session' + (shownWeekPlan.length - doneShown === 1 ? '' : 's') + ' left this week'
                    + (live ? '. ' + live.session.name.split(' - ')[0] + ' is still open.' : '.')
                    // The drag hint, said once, in the footer of the strip it is about.
                    + (doneShown < shownWeekPlan.length ? ' Hold one to move it.' : '')}
              </span>
              {/* The way to change which days you train, on the object that shows them. It was
                  reachable only by moving one session inside the builder, one week at a time, which
                  is a different act - that is "the gym was shut on Thursday", this is "I do not
                  train Thursdays". */}
              <span className="shrink-0 flex items-center gap-3">
                {mergeable.length >= 2 && (
                  <button onClick={() => setMergeOpen({ ids: [] })} className="hit" style={{ color: 'var(--link)' }}>
                    Merge days
                  </button>
                )}
                <button onClick={() => go('schedule', { blockId: block.id })} className="hit flex items-center gap-1" style={{ color: 'var(--link)' }}>
                  Change days <Icon.chevron width="14" height="14" />
                </button>
              </span>
            </div>
          )}
          {viewingAhead && mergeable.length >= 2 && (
            <button onClick={() => setMergeOpen({ ids: [] })} className="w-full py-2.5 text-[12px]" style={{ borderTop: '2px solid var(--border)', color: 'var(--link)' }}>
              Fewer days in week {shownWeek}? Merge sessions
            </button>
          )}
          {/* Anything the week cannot place. A session whose weekday is missing or out of range - an
              import with more days than a week has, an older block built before the day was clamped
              - belongs to no column, and a strip that iterates Monday to Sunday would simply not
              draw it. It would be a session in the plan, counted by the line below, that you could
              not open from this screen at all. */}
          {(() => {
            const lost = shownWeekPlan.filter(x => !(x.session.dayOfWeek >= 0 && x.session.dayOfWeek <= 6));
            if (!lost.length) return null;
            return (
              <div className="px-3 py-2.5" style={{ borderTop: '2px solid var(--border)' }}>
                <div className="pf text-[11px] uppercase mb-1.5" style={{ color: 'var(--muted)', letterSpacing: '0.1em' }}>No day set</div>
                <div className="flex flex-wrap gap-1.5">
                  {lost.map(({ session, live: inPlay }) => (
                    <button key={session.id} onClick={() => (inPlay && onResume ? onResume(session, block) : onOpen(session, block))}
                      className="px-2.5 py-2 text-[12px]" style={{ border: '2px solid var(--border)', background: 'var(--surface2)' }}>
                      {session.name.split(' - ')[0]}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
          {(isDeload || isIntro) && !viewingAhead && (
            <div className="text-[11px] px-3 py-2 leading-snug" style={{ borderTop: '2px solid var(--border)', background: 'color-mix(in srgb, var(--warn) 14%, var(--surface2))', color: 'var(--warn-ink)' }}>
              {isDeload
                ? 'Deload week. Lighter on purpose, so the next four weeks start on a fresh body.'
                : 'Intro week, and it is meant to feel easy. Everything stops a rep or two further from failure than it will from next week on: this is the week that earns the ' + (block.weeks - 1) + ' after it.'}
            </div>
          )}
          {viewingAhead && (
            <button onClick={() => { setWeekAt(null); setWeekPick(false); }}
              className="w-full py-3 text-[12px]" style={{ borderTop: '2px solid var(--border)', background: 'var(--surface2)' }}>
              Back to week {prog.week}
            </button>
          )}
        </Card>
        {mergeOpen && mergeWeek != null && (
          <MergeDaysSheet block={block} week={mergeWeek} logs={t.logs} custom={t.custom} today={today}
            restSec={t.prefs.restSec} initial={mergeOpen.ids} onApply={applyMerge} onClose={() => setMergeOpen(null)} />
        )}

      </>)}

      {block && blockDone && (
        <Card className="p-4 mb-4" style={{ background: 'color-mix(in srgb, var(--good) 12%, var(--surface2))' }}>
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--good)' }}>Programme finished</div>
          <div className="text-[15px] font-bold mb-1">{block.name}</div>
          <div className="text-[12px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
            All {block.weeks} weeks are behind you. See what moved, then run it again or pick your next programme below.
          </div>
          <button onClick={() => go('review', { blockId: block.id })} className="pixel-btn w-full h-14 font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            See how it went
          </button>
          {/* A programme with versions runs them in turn: the next emphasis is one tap, the same
              movements, so last block's weights are still there to beat. */}
          {nextUp && onStartProgramme && (
            <button onClick={() => onStartProgramme(nextUp.key, today)} className="w-full text-left mt-3 p-3 pixel-box" style={{ background: 'var(--card)', boxShadow: 'none' }}>
              <div className="text-[14px] font-bold">Next: {nextUp.variant.label}</div>
              <div className="text-[12px] mt-0.5 leading-snug" style={{ color: 'var(--muted)' }}>
                {(Training.familyOf(nextUp.key) || {}).name}, the next version along. Same movements, so your weights carry over.
              </div>
            </button>
          )}
        </Card>
      )}

      {/* ---- nothing running: the programmes ARE the empty state ----
          Like Cook, where the recipes are the page rather than a link to one: the buddy says one
          line, and the plans sit right under it, each a tap from its whole week. */}
      {!block && (
        <div className="flex items-start gap-3 mb-4">
          <div className="pixel-box p-1 shrink-0" style={{ background: 'var(--surface3)', boxShadow: 'none', lineHeight: 0 }}>
            <BuddyAvatar buddy={db.buddy || {}} px={2} />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold mb-1 leading-tight">
              {t.logs.length ? 'Nothing running right now' : 'Pick a programme'}
            </div>
            <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
              {t.logs.length
                ? 'Pick your next programme and I will keep the numbers from the last one.'
                : 'Written plans, ready to run. Tap one to see the whole week, then start it.'}
            </div>
          </div>
        </div>
      )}
      {(!block || blockDone) && (
        <>
          {blockDone && <div className="text-[15px] font-bold mb-3">Pick your next programme</div>}
          <ProgrammeGallery db={db} className="mb-4" onStart={onStartProgramme} onCustomise={(key) => onCustomiseProgramme(key)}
            onCommunity={(pub) => go('library', { pub: pub })} onCommunityAll={() => go('library')} />
        </>
      )}
      {!block && onFreeform && (
        <button onClick={() => setWhyEmpty(true)} className="w-full py-2 mb-4 text-[12px]" style={{ color: 'var(--link)' }}>
          Or start an empty session and log what you did
        </button>
      )}

      {/* ---- the gap used to shout from here, and it has been moved to where it can be acted on ----
              A volume gap is a question about what to BUILD. Once a block is running it is not a
              question any more: you chose this plan, and being told every time you open the tab that
              it is short on calves is nagging you about a decision already made. Worse since imports
              run as written, where the gap is the coach's deliberate choice and not an oversight.
              It lives on the draft screen while you are building, and behind Your blocks after, both
              of which are places you went looking for it. ---- */}

      {/* The "last session" card used to sit here: which session, when, its sets and its tonnage,
          with a way into History. It is History's first row with different furniture - the same
          session, the same two numbers, one screen apart - and the tab it sat on is the one you open
          to decide the next hour rather than to admire the last one. History is a labelled button a
          few pixels below, which is the honest way to offer a record of what you did. */}

      {/* ---- MORE: everything below the week, as one list (design-plans/34-overhaul/05) ------------
          It used to be five controls in three shapes: a "Change this block" card, a row of three
          buttons and a centred "Empty session" link. They are all places to go, so they take the
          app's own list for places to go - SettingsRow, as on You - with a chevron each and a muted
          line where the name alone does not say enough.
          - History, Progress and Blocks are unconditional, as before: Blocks has to stay reachable
            at the end of every block, and Progress answers "am I getting stronger".
          - Empty session is for the days that are not in the plan: a class, a holiday gym, a bit of
            arms on the way past. Only once there is a block for it to be an exception to. */}
      {(() => {
        const rows = [
          { key: 'history', label: 'History', status: 'Sessions and lifts', icon: 'history', onClick: () => go('history') },
          // The library, reachable while one is running: the next programme is chosen before this
          // one ends, not after.
          block && !blockDone && { key: 'programmes', label: 'Programmes', status: 'Macrosaurus picks and the community', icon: 'book', onClick: () => go('programmes', { from: 'home' }) },
          { key: 'block', label: block && !blockDone ? 'My programme' : 'Programmes', status: block && !blockDone ? (block.weeks + ' weeks · ' + (block.sessions || []).slice().sort((x, y) => x.dayOfWeek - y.dayOfWeek).map(x => WEEKDAYS[x.dayOfWeek]).filter((d, i, arr) => arr.indexOf(d) === i).join(' ')) : 'Start or pick one', icon: 'calendar', onClick: () => go('block') },
          block && !blockDone && onFreeform && { key: 'empty', label: 'Empty session', status: 'For a day that is not in the plan', icon: 'plus', onClick: () => setWhyEmpty(true) },
          onTalk && typeof TabBox === 'function' && { key: 'ask', label: 'Ask ' + (((db.buddy || {}).hatched === false ? null : (db.buddy || {}).name) || 'Chompers'), status: 'Swaps, soreness, what to lift next', node: <BuddyAvatar buddy={db.buddy || {}} px={1.1} />,
            onClick: () => { setAskOpen(true); setTimeout(() => { const el = document.querySelector('.ms-asksheet .ms-boxtype'); el && el.focus(); }, 60); } },
        ].filter(Boolean);
        return (
          <Section menu title="More">
            {rows.map(r => <Row key={r.key} icon={r.node || <PixelGlyph kind={r.icon} size={24} />} title={r.label} sub={r.status} onClick={r.onClick} />)}
          </Section>
        );
      })()}

      {/* This used to set a piece of state that nothing rendered, so the link was a dead button: the
          one way into a session outside the plan, and it did nothing at all. */}
      {askOpen && <Sheet title="Ask about your training" onClose={() => setAskOpen(false)}>
        <div className="ms-asksheet"><TabBox db={db} text="A swap, a sore knee, what to lift next. Ask me anything about your training." mode="ask"
          placeholder="Ask about your training" onTalk={onTalk} /></div>
      </Sheet>}
      {whyEmpty && (
        <ConfirmDialog title="Start an empty session?"
          body="Nothing prescribed - you add the movements as you go. It is for the days that are not in your programme: a class, a holiday gym, a bit of arms on the way past. It still counts towards your volume and your records, and it does not touch the week's plan."
          confirmLabel="Start one" confirmKind="accent"
          onConfirm={onFreeform} onClose={() => setWhyEmpty(false)} />
      )}

      {/* Pricing copy, so it is for people who have not bought yet. A subscriber being told what is
          free and what is Premium is being sold something they already own. */}
      {!isPremium && t.logs.length === 0 && (
        <div className="text-[11px] leading-snug mt-4 text-center" style={{ color: 'var(--muted2)' }}>
          Logging and the programmes are free and always will be. The coaching write-ups are the Premium part.
        </div>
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
