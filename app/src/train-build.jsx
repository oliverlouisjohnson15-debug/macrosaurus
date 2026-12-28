/* ---- train build ----------------------------------------------------------------------
 * building and editing a block: the preview, the wizard, the editor, one session
 *
 * Part of the Train module, which was one 6,200-line file. The sources have no imports:
 * build.mjs concatenates them in the order given by app/src/manifest.json and hands the lot
 * to Babel, so everything here shares one scope with the rest of the app. Function
 * declarations hoist across the whole bundle, which is why these files can call each other
 * freely; module-level `const` does not, so anything declared with one has to appear before
 * the code that reads it AT MODULE SCOPE. Nothing here does, but that is the rule.
 * ------------------------------------------------------------------------------------- */
function MesoGrid({ weeks, sessions }) {
  if (!weeks || !weeks.length || !sessions || !sessions.length) return null;
  const peak = Math.max.apply(null, weeks.map(w => Math.max.apply(null, w.sessions.map(s => s.sets).concat([1]))));
  return (
    <div className="flex gap-1.5">
      <div className="flex flex-col gap-1 pt-[13px] shrink-0">
        {weeks.map(w => (
          <span key={w.week} className="pf text-[11px] w-4" style={{ height: 22, lineHeight: '22px', letterSpacing: '0.06em', color: w.deload ? 'var(--warn-ink)' : 'var(--muted)' }}>W{w.week}</span>
        ))}
      </div>
      <div className="flex-1 min-w-0">
        <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(' + sessions.length + ',1fr)' }}>
          {sessions.map((s, i) => (
            <span key={i} className="pf text-[11px] text-center truncate" style={{ letterSpacing: '0.04em', color: 'var(--muted2)' }}>{s.name.length > 6 ? s.name.slice(0, 5) : s.name}</span>
          ))}
        </div>
        <div className="flex flex-col gap-1 mt-1">
          {weeks.map(w => (
            <div key={w.week} className="grid gap-1" style={{ gridTemplateColumns: 'repeat(' + sessions.length + ',1fr)' }}>
              {w.sessions.map((s, i) => (
                <div key={i} title={s.name + ', week ' + w.week + ': ' + s.sets + ' sets'}
                  className="flex items-center justify-center text-[11px] tnum"
                  style={{
                    height: 22, boxSizing: 'border-box', border: '2px solid var(--border)', transition: 'background .25s ease',
                    // The Seg's ink, not gold: gold is a screen's one primary action (DESIGN.md), and
                    // twenty gold cells sat right above the gold button on every screen this draws on.
                    background: w.deload ? 'var(--surface2)' : 'color-mix(in srgb, var(--seg-on) ' + Math.min(100, Math.max(12, Math.round(s.sets / peak * 100))) + '%, var(--track))',
                    color: w.deload ? 'var(--muted)' : (s.sets / peak > 0.55 ? 'var(--seg-on-text)' : 'var(--text)'),
                  }}>{s.sets}</div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// A block, read into the shape MesoGrid wants. Reads the block itself rather than recomputing
// anything: training.js owns the numbers, this only arranges them.
function readBlock(block) {
  if (!block) return null;
  const weeks = [];
  for (let w = 1; w <= (block.weeks || 4); w++) {
    const ss = Training.weekSessions(block, w);
    if (!ss.length) continue;
    weeks.push({
      week: w, deload: ss.some(s => s.deload),
      sessions: ss.map(s => ({
        name: s.name, moves: (s.exercises || []).length, mins: sessionMins(s.exercises),
        sets: (s.exercises || []).reduce((a, e) => a + ((e.target && e.target.sets) || 0), 0),
      })),
    });
  }
  if (!weeks.length) return null;
  const s1 = weeks[0].sessions;
  // "Upper A, Lower A, Upper B, Lower B" said back as "UPPER / LOWER x2", which is how anybody who
  // trains would describe it, and how the split reads at a glance in a panel header.
  const bases = [];
  s1.forEach(s => { const b = s.name.replace(/\s+[A-Z0-9]$/, '').trim(); if (bases.indexOf(b) === -1) bases.push(b); });
  const rounds = bases.length ? Math.round(s1.length / bases.length) : 1;
  return {
    weeks: weeks, sessions: s1,
    weekSets: s1.reduce((a, s) => a + s.sets, 0),
    minutesEach: Math.round(s1.reduce((a, s) => a + s.mins, 0) / s1.length),
    movesEach: Math.round(s1.reduce((a, s) => a + s.moves, 0) / s1.length),
    splitName: bases.join(' / ') + (rounds > 1 ? ' x' + rounds : ''),
  };
}


// ---- block builder / editor -------------------------------------------------------------------
function BlockBuilder({ db, update, showToast, isPremium, onUpgrade, blockId, draft, onBack, onStart, onSchedule }) {
  const t = tdb(db);
  const saved = blockId ? t.blocks.filter(b => b.id === blockId)[0] : null;
  const [block, setBlock] = useState(() => JSON.parse(JSON.stringify(draft || saved || Training.generateBlock({ daysPerWeek: 4, weeks: 4 }))));
  const [week, setWeek] = useState(() => {
    const b = draft || saved;
    if (!b || !b.startISO) return 1;
    const p = Training.blockProgress(b, Store.todayISO());
    return p.done ? 1 : Math.min(p.week, b.weeks || 1);
  });
  const [picking, setPicking] = useState(null);   // { sessionId }
  const [name, setName] = useState(block.name);
  const [startISO, setStartISO] = useState(block.startISO || Store.todayISO());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [share, setShare] = useState(() => !!(saved && saved.shared));
  const [weekPick, setWeekPick] = useState(false);
  const [confirmSwitch, setConfirmSwitch] = useState(null);
  const skipSwitchCheck = useRef(false);
  const [openDay, setOpenDay] = useState(null);
  const [openRegion, setOpenRegion] = useState(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // { text, before, was } - the receipt for a day-count change, and the block as it stood before it.
  const [daysResult, setDaysResult] = useState(null);
  /* Everything on this screen is an edit buffer: sets, movements, the name, the start date, the
     week you are looking at. None of it is written until the button at the bottom says so, which is
     the right model for a screen where one tap changes twelve weeks - and it meant the back arrow
     silently threw away a block you had just spent five minutes rebuilding, without a word. The
     snapshot is taken once, on open, and compared with what is on screen. */
  const opened = useRef(null);
  const nowJSON = JSON.stringify({ b: block, n: name, s: startISO, sh: share });
  if (opened.current === null) opened.current = nowJSON;
  const dirty = opened.current !== nowJSON;
  // A block that has never been saved is ALL unsaved work - the wizard's answers, the generator's
  // run, or a programme you opened to make yours - so leaving it loses the lot whether or not you
  // touched anything on the way past.
  const leave = () => { if (dirty || isNew) setConfirmLeave(true); else onBack(); };
  useBackClose(leave);
  // Which days of this block already have a session logged against them, so a finished day reads as
  // finished here as well as on the Train tab.
  // ... and which of those are still being written, so a session you are half-way through does not
  // wear the same tick as one you finished. The start button below reads the same pair.
  const comp = Training.completion(block, tdb(db).logs, Store.todayISO(), Date.now());
  const logBySession = comp.logBySession;
  // The block being edited decides which landmarks it is judged against, not the wizard's last answer.
  const targets = trainTargets(db, block ? block.style : undefined);
  // Where a running block has got to. Null for one that has not started, which is the case with no
  // trained weeks to protect and so no floor on what an edit may touch.
  const prog = block && block.startISO ? Training.blockProgress(block, Store.todayISO()) : null;
  const isNew = !saved;

  const sessions = Training.weekSessions(block, week).slice().sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  /* Reordering a day is an edit to the PLAN, so it reaches this week and every week after it - the
     same reach as replacing a movement here, and for the same reason: a running order that reverts
     the moment the week turns over is not an answer to "I want legs to start with squats". Weeks
     already trained stay as they were. Like every edit on this screen it waits in the buffer until
     the button at the bottom writes it. */
  const dragDay = sessions.filter(s => s.id === openDay)[0] || null;
  const dragRows = dragDay ? dragDay.exercises.slice().sort((a, b) => a.order - b.order) : [];
  const dnd = useDragList({
    ids: dragRows.map(it => it.id),
    onDrop: (id, to) => { if (dragDay) edit(b => { Training.moveSlotInBlock(b, dragDay.id, id, to, prog ? prog.week : null); }); },
    unitOf: (id) => (dragRows.filter(x => x.id === id)[0] || {}).supersetGroup || null,
    disabled: !!picking,
  });
  const cov = Training.coverage(Training.blockWeekVolume(block, week, t.custom), targets);
  // Movements the plan left open, e.g. "Squat (Your Choice)". Empty for anything the app generated,
  // which never leaves a slot open: it has already made the pick.
  const choices = Training.blockChoices(block, t.custom);
  const techniques = Training.weekSessions(block, 1).reduce((a, s) => a + (s.exercises || []).filter(e => e.technique).length, 0);

  /* ---- changing the day count -------------------------------------------------------------------
     Training.setDaysPerWeek does the work and this shows the receipt: the change is applied into the
     same edit buffer as a set stepper, so nothing is written
     until the exits at the bottom of the page say so, and Undo puts the block back as it was.

     The floor is the one every editing route on this screen uses. A block three weeks in keeps those
     three weeks at the day count they were actually run at, because they are a record of what was
     lifted rather than a plan to edit. */
  const dayCount = block.daysPerWeek || Training.weekSessions(block, 1).length;
  function applyDays(n) {
    if (n === dayCount) return;
    const before = JSON.parse(JSON.stringify(block));
    const res = Training.setDaysPerWeek(block, n, {
      custom: t.custom, targets: targets, gym: currentGym(db),
      dislikes: t.prefs.dislikes, sessionMinutes: t.prefs.sessionMinutes || 60,
      fromWeek: prog ? prog.week : null,
    });
    if (!res.changed) return;
    const say = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    const parts = [];
    if (res.added.length) parts.push('Added ' + say(res.added) + ', every week.');
    if (res.removed.length) parts.push('Took out ' + say(res.removed) + '.');
    if (res.fromWeek > 1) parts.push('Week' + (res.fromWeek > 2 ? 's 1 to ' + (res.fromWeek - 1) : ' 1') + ' you have already trained, so ' + (res.fromWeek > 2 ? 'they were' : 'it was') + ' left alone.');
    // The sets moved because the week did, and a block that quietly gained thirty sets is worth a
    // sentence: the volume panel above is already redrawn, this says which way to look.
    const shown = Math.max(week, res.fromWeek || 1);
    const sets = Training.weekSessions(res.block, shown)
      .reduce((a, s) => a + (s.exercises || []).reduce((x, e) => x + ((e.target && e.target.sets) || 0), 0), 0);
    parts.push('Week ' + shown + ' is now ' + sets + ' hard sets across ' + res.days + ' days.');
    setBlock(res.block);
    setOpenDay(null);
    setDaysResult({ text: parts.join(' '), before: before, was: res.was });
  }
  function undoDays() {
    if (!daysResult) return;
    setBlock(daysResult.before);
    setOpenDay(null);
    setDaysResult(null);
  }
  function edit(fn) { setBlock(b => { const n = JSON.parse(JSON.stringify(b)); fn(n); return n; }); }
  function setSets(sessionId, itemId, delta) {
    edit(b => {
      const s = b.sessions.filter(x => x.id === sessionId)[0];
      const it = s.exercises.filter(x => x.id === itemId)[0];
      it.target.sets = Math.max(1, Math.min(8, it.target.sets + delta));
    });
  }
  function removeItem(sessionId, itemId) {
    edit(b => { const s = b.sessions.filter(x => x.id === sessionId)[0]; s.exercises = s.exercises.filter(x => x.id !== itemId); });
  }
  /* Replacing a movement on the block screen changes the PLAN, which is what this screen is for, so
     it moves every week rather than asking the mid-block question about tonight. What it must not do
     is move weeks that have already happened. This editor opens on running blocks as well as new
     ones - the save button on it says in as many words that changes apply to the weeks you have not
     trained yet - so a block already three weeks in gets the same floor every other route uses, and
     only a block that has not started moves the lot.

     What it moves is the ROW that was tapped, in every week ahead of you - not every row that
     happens to hold the same movement. A day can programme the same lift twice on purpose (a heavy
     set and a back-off) and an upper/lower split writes the same day twice a week, so matching on
     the movement made "change this one to the wide grip" silently change four rows when the question
     was asked about one.

     It says nothing when it works, which is how everything else on this screen behaves: adding a
     movement and taking one out are both silent, because the edit is in front of you and none of it
     is written until the button at the bottom of the page says so. The one case worth a word is a
     replacement that could not move anything. */
  function replaceItem(sessionId, itemId, exId) {
    setPicking(null);
    const s0 = (block.sessions || []).filter(x => x.id === sessionId)[0];
    const row = s0 && (s0.exercises || []).filter(x => x.id === itemId)[0];
    if (!row || row.exerciseId === exId) return;
    const fromId = row.exerciseId;
    // Null only for a block that has not begun. A running one is floored at the week it is on, so
    // the weeks behind it stay a record of what was actually lifted.
    const from = prog ? prog.week : null;
    // Counted before the edit, because afterwards there is nothing left to count.
    const reach = Training.slotReach(block, sessionId, itemId, from);
    // Nothing left to change: this line only exists in weeks behind the one you are on, and those
    // are a record of what was lifted rather than a plan to edit. Saying "replaced" over a block
    // that did not move is worse than saying nothing.
    if (!reach) {
      const fromEx = Training.byId(fromId, t.custom);
      showToast && showToast((fromEx ? fromEx.name : 'That movement')
        + ' only appears in weeks you have already trained, so nothing changed.');
      return;
    }
    edit(b => { Training.swapSlotInBlock(b, sessionId, itemId, exId, from); });
  }
  function addItem(sessionId, exId) {
    setPicking(null);
    edit(b => {
      const s = b.sessions.filter(x => x.id === sessionId)[0];
      // Prescribed the way THIS block prescribes things. A movement dropped into a min-max block was
      // arriving with the volume model's ramp - three reps in reserve in week one, walking down -
      // in the middle of a block where every other movement takes its last set to failure.
      s.exercises.push(Object.assign({ id: exId + '_' + trainUid(), order: s.exercises.length },
        Training.newItemFor(exId, { style: b.style, week: s.week, window: s.window, custom: t.custom })));
    });
  }
  // Where a programme came from, so the way back to it as written is always one tap. Offered only on
  // a block that has not been saved yet: rebuilding it mints fresh session ids, and on a block that
  // is already running those are what the logs point at.
  const fromProgramme = isNew && block.sourceRef && block.sourceRef.kind === 'programme'
    ? Training.programmeOf(block.sourceRef.name) : null;
  function resetToProgramme() {
    const fresh = Training.programmeBlock(block.sourceRef.name, { custom: t.custom, startISO: startISO, name: name, additions: !!block.sourceRef.additions });
    setConfirmReset(false);
    if (!fresh) return;
    fresh.id = block.id;
    setBlock(fresh);
    showToast && showToast('Back to ' + fromProgramme.name + ' as written.');
  }
  /* ---- the Macrosaurus additions, and a priority muscle ------------------------------------------
     Both are changes to a block that has not been run yet. The additions layer rebuilds the block
     from the programme, because it adds and swaps lines the author did not write; the priority muscle
     adds a set and moves a line, and keeps the block as it stood a moment before it (stripped on
     save) so choosing a different muscle, or none, starts again from there rather than stacking. */
  const hasAdditions = !!(fromProgramme && Training.PROGRAMME_ADDITIONS[block.sourceRef.name]);
  const additionsOn = !!(block.sourceRef && block.sourceRef.additions);
  function toggleAdditions() {
    const fresh = Training.programmeBlock(block.sourceRef.name, { custom: t.custom, startISO: startISO, name: name, additions: !additionsOn });
    if (!fresh) return;
    fresh.id = block.id;
    if (block.priority) Training.applyPriority(fresh, block.priority, { custom: t.custom });
    setBlock(fresh);
    opened.current = JSON.stringify({ b: fresh, n: name, s: startISO, sh: share });
    showToast && showToast(additionsOn ? 'Back to ' + fromProgramme.name + ' as written.' : 'Macrosaurus additions added.');
  }
  const [priorityOpen, setPriorityOpen] = useState(false);
  // Only muscles this block trains as a main mover can be a priority: anything else has no line to
  // lift. Read off week 1, which is the shape every week repeats.
  const priorityChoices = Training.MUSCLES.filter(m => Training.weekSessions(block, 1).some(sess =>
    (sess.exercises || []).some(e => (Training.setContribution(Training.byId(e.exerciseId, t.custom) || {})[m] || 0) >= 1)));
  function pickPriority(m) {
    setBlock(b => {
      const n = JSON.parse(JSON.stringify(b));
      if (n._beforePriority) n.sessions = n._beforePriority; else n._beforePriority = JSON.parse(JSON.stringify(n.sessions));
      delete n.priority;
      if (m) Training.applyPriority(n, m, { custom: t.custom }); else delete n._beforePriority;
      return n;
    });
  }
  // `later` saves the block to your shelf without beginning it: no start date, nothing retired, and
  // no question about switching, because nothing is being switched. Building a plan and running a
  // plan are separate decisions, and an app that can only do both at once makes you keep a coach's
  // programme in your camera roll until the week you are ready for it.
  function save(later, quiet) {
    // Abandoning a block halfway is the most common way people make no progress: nothing runs long
    // enough to tell you whether it worked. So starting a second one while the first is still going
    // asks once. It is a question, not a block: their training, their call.
    if (isNew && !later && !skipSwitchCheck.current) {
      const live = activeBlock(db);
      if (live && !Training.blockProgress(live, Store.todayISO()).done) {
        setConfirmSwitch(live);
        return;
      }
    }
    const out = Object.assign({}, block, {
      name: name.trim() || block.name,
      startISO: later ? null : startISO,
      shared: share,
    });
    delete out._beforePriority;
    trainUpdate(update, (tr) => {
      const i = tr.blocks.findIndex(b => b.id === out.id);
      if (i >= 0) tr.blocks[i] = out;
      else {
        // Starting a new block retires whatever was running, so "the current block" is never
        // ambiguous. Saving one for later retires nothing: it is not competing with anything yet.
        if (!later) tr.blocks.forEach(b => { if (!b.archived) b.archived = true; });
        tr.blocks.push(out);
      }
      // A day count changed here is a change of mind about your WEEK, not about this block alone, so
      // the next thing you build starts from the answer you just gave rather than asking again. Only
      // when it was actually changed on this visit: opening an old three-day block to read it must
      // not quietly move your default.
      if (daysResult) tr.prefs = Object.assign({}, tr.prefs, { daysPerWeek: out.daysPerWeek });
    });
    // Publishing is fire and forget: it must never be able to fail the save of your own block.
    if (share) submitPublicBlock(out, tdb(db).prefs, tdb(db).custom);
    else if (saved && saved.shared) retractPublicBlock(out.id);
    opened.current = JSON.stringify({ b: out, n: name, s: startISO, sh: share });
    // Saved on the way into a session rather than on the way out of the screen: nothing to announce
    // and nowhere to go.
    if (quiet) return;
    showToast && showToast(later ? 'Saved to your programmes. Start it whenever you like.'
      : isNew ? 'Programme saved.' : 'Programme updated.');
    /* A NEW block that starts now goes straight to the days question.
       The plan is the hard part and the calendar is the easy one, so the calendar was never asked
       about: a block was built, given a default week, and handed over. The default is a good one and
       it is still only a guess about somebody's Tuesdays - and the moment it is cheapest to correct
       is now, before the first session has been run against it. Editing a block already underway
       goes back where it came from, because that is a change of mind about a plan, not a first
       answer to a question nobody asked. */
    if (isNew && !later && onSchedule) { onSchedule(out.id); return; }
    onBack();
  }
  function remove() {
    if (saved && saved.shared) retractPublicBlock(block.id);
    trainUpdate(update, (tr, d) => { tr.blocks = tr.blocks.filter(b => b.id !== block.id); tombstone(d, [block.id]); });
    showToast && showToast('Programme deleted.');
    onBack();
  }

  return (
    <div className="fade-in pb-2">
      <SubHeader back={leave} backLabel="Back" title={isNew ? 'Your new programme' : 'Edit programme'} />
      

      <Field label="Name"><TextInput value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Starts" hint="Week 1 runs from this date.">
        <input type="date" value={startISO} onChange={e => setStartISO(e.target.value)}
          className="w-full pixel-box px-3 py-3 text-[14px]" style={{ background: 'var(--surface2)', color: 'var(--text)' }} />
      </Field>

      {hasAdditions && isNew && (
        <div className="mb-3">
          <RowToggle label="Macrosaurus additions" on={additionsOn} onClick={toggleAdditions} />
          <div className="text-[12px] -mt-1 px-0.5" style={{ color: 'var(--muted)' }}>
            {Training.programmeSummary(block.sourceRef.name, t.custom).additions.note} Off, this is {fromProgramme.name} exactly as it was written.
          </div>
        </div>
      )}
      {priorityChoices.length > 0 && (
        <div className="mb-3">
          <Row title="Priority muscle" sub={block.priority ? 'A set more in every session that trains it, and earlier in the session' : 'Optional. Pick a weak point and it gets more work, while you are fresh'}
            value={block.priority ? Training.MUSCLE_LABEL[block.priority] : 'None'} onClick={() => setPriorityOpen(true)} />
        </div>
      )}
      {priorityOpen && (
        <ActionSheet kicker="Priority muscle" title="Which one needs more?" onClose={() => setPriorityOpen(false)}
          actions={[{ label: 'None', sub: block.priority ? 'Back to the programme as it was before' : null, onClick: () => pickPriority(null) }].concat(
            priorityChoices.map(m => ({ label: Training.MUSCLE_LABEL[m], sub: block.priority === m ? 'Current choice' : null, onClick: () => pickPriority(m) })))} />
      )}

      {/* The week you are looking at, and the dates it covers. A row of "W1 W2 W3 W4" tabs told you
          which week but never WHEN, so you could not tell whether you were looking at this week or
          one three weeks out. A named range answers both. */}
      <button onClick={() => setWeekPick(!weekPick)} className="w-full pixel-box p-4 mb-2 flex items-center justify-between gap-2" style={{ background: 'var(--card)' }}>
        <span className="min-w-0 text-left">
          <span className="pf text-[11px] block" style={{ color: 'var(--accent-ink)' }}>
            Week {week}{Training.weekSessions(block, week).some(x => x.deload) ? ' · deload' : ''}
          </span>
          <span className="block text-[11px] mt-1" style={{ color: 'var(--muted)' }}>{weekRangeLabel(startISO, week)}</span>
        </span>
        <span style={{ color: 'var(--muted2)', transform: weekPick ? 'rotate(90deg)' : 'none', transition: 'transform .12s' }}>
          <Icon.chevron width="16" height="16" />
        </span>
      </button>
      {weekPick && (
        <div className="mb-4">
          {Array.from({ length: block.weeks }, (_, i) => i + 1).map(w => {
            const deload = Training.weekSessions(block, w).some(x => x.deload);
            return (
              <button key={w} onClick={() => { setWeek(w); setWeekPick(false); }}
                className="w-full pixel-box p-3 mb-2 flex items-center justify-between gap-2 text-left"
                style={{ background: week === w ? 'color-mix(in srgb, var(--accent) 16%, var(--surface2))' : 'var(--surface2)' }}>
                <span className="pf text-[11px]" style={{ color: week === w ? 'var(--accent-ink)' : 'var(--text2)' }}>Week {w}</span>
                <span className="text-[11px]" style={{ color: deload ? 'var(--warn)' : 'var(--muted)' }}>
                  {deload ? 'deload' : weekRangeLabel(startISO, w)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* ---- Week volume, per `Build a block v3.dc.html` ----
          Every muscle, not the worst five, and drawn as a POSITION on its own MEV-to-MRV band rather
          than as a bar filling up. The distinction matters here more than anywhere: a filling bar
          says more is better, and the entire point of this panel is that there is a top to the range
          as well as a bottom. The legend is there because a shaded band and a marker mean nothing
          until somebody says once what they are. */}
      {/* Four body-region groups rather than all seventeen muscles laid open at once. The headline -
          "all covered", or how many are short - answers the only question most visits are asking; a
          region only needs opening when something in it wants a look, and each muscle inside is
          still drawn as a POSITION on its own MEV-to-MRV band, never a bar filling up. */}
      <Card className="p-4 mb-4">
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <div className="pf text-[11px] uppercase" style={{ color: 'var(--muted)' }}>Week {week} volume</div>
          <div className="text-[11px]" style={{ color: cov.gaps.length || cov.overs.length ? 'var(--warn)' : 'var(--good)' }}>
            {cov.totalSets} sets · {cov.overs.length ? cov.overs.length + ' past recovery' : cov.gaps.length ? cov.gaps.length + ' short' : 'all covered'}
          </div>
        </div>
        {(() => {
          const GROUPS = [
            { key: 'legs', label: 'Legs', regions: ['legs'] },
            { key: 'back', label: 'Back', regions: ['back'] },
            { key: 'chest', label: 'Chest & shoulders', regions: ['chest', 'delts'] },
            { key: 'rest', label: 'Arms, core & the rest', regions: ['arms', 'core'] },
          ];
          return (
            <div className="flex flex-col gap-2">
              {GROUPS.map(g => {
                const rows = cov.rows.filter(r => g.regions.indexOf(Training.REGION[r.muscle]) !== -1);
                if (!rows.length) return null;
                const regionSets = rows.reduce((a, r) => a + r.sets, 0);
                const short = rows.filter(r => r.sets < r.mev).length;
                const over = rows.filter(r => r.sets > r.mrv).length;
                const open = openRegion === g.key;
                return (
                  <div key={g.key} className="pixel-box" style={{ background: 'var(--surface2)' }}>
                    <button onClick={() => setOpenRegion(open ? null : g.key)} className="w-full flex items-center justify-between gap-2 p-3 text-left">
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold">{g.label}</span>
                        <span className="block text-[11px] mt-0.5 truncate" style={{ color: 'var(--muted2)' }}>
                          {rows.map(r => r.label.toLowerCase()).join(', ')}
                        </span>
                      </span>
                      <span className="shrink-0 text-[12px] tnum flex items-center gap-2"
                        style={{ color: over ? 'var(--warn-ink)' : short ? 'var(--muted)' : 'var(--good-ink)' }}>
                        {regionSets} sets
                        <span style={{ color: 'var(--muted2)', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .12s' }}><Icon.chevron width="16" height="16" /></span>
                      </span>
                    </button>
                    {open && (
                      <div className="px-3 pb-3 flex flex-col gap-2.5">
                        {rows.map(r => <CoverageRow key={r.muscle} row={r} compact />)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
        <Collapsible label="See it on a body" sub="Show" variant="inline" className="mt-2">
          <MuscleMap coverage={cov} />
        </Collapsible>
      </Card>

      {/* What a second min-max block adds, since it adds nothing else: no extra sets, no extra
          weeks, no harder RIR. Worth saying plainly on the screen where you accept the block. */}
      {techniques > 0 && (
        <div className="text-[12px] mb-4 leading-snug px-3 py-3"
          style={{ background: 'color-mix(in srgb, var(--warn) 12%, var(--surface2))', color: 'var(--text2)' }}>
          {techniques} {techniques === 1 ? 'movement finishes' : 'movements finish'} with an intensity technique on the last set - drop sets, myo-reps, partials past the point the set would have ended. That is what this block adds over the last one: the volume and the weeks are the same.
        </div>
      )}

      {/* Slots the programme deliberately left open. A written plan that says "Squat (Your Choice)"
          and lists six of them is not being vague: it is saying this slot is about the pattern, and
          the gym you are standing in decides the rest. So the slot survives the import and gets
          asked once, here, before the block starts - and picking moves every week of the block at
          once, because a programme that squats in week one and hack squats in week four is not the
          programme. */}
      {choices.length > 0 && (
        <Card className="p-4 mb-4">
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--accent-ink)' }}>Your call</div>
          <div className="text-[12px] mb-3 leading-snug" style={{ color: 'var(--muted)' }}>
            {choices.length === 1 ? 'One movement in this plan is' : choices.length + ' movements in this plan are'} left up to you. Pick a default here - you can switch at each workout.
          </div>
          {choices.map(c => (
            <div key={c.key} className="mb-3">
              <div className="text-[12.5px] font-semibold mb-1">{c.label}</div>
              <div className="text-[11px] mb-2" style={{ color: 'var(--muted2)' }}>{c.sessions.join(', ')}</div>
              <div className="flex gap-2 flex-wrap">
                {c.options.map(id => {
                  const ex = Training.byId(id, t.custom);
                  const on = c.picked === id;
                  return (
                    <button key={id} onClick={() => edit(b => { Training.applyChoice(b, c.key, id); })}
                      className="pixel-box px-2.5 text-[11px]" style={{
                        minHeight: 44,
                        // The picked one wears the app's one "this is the chosen thing" treatment:
                        // the accent as a FILL with --on-accent as its ink, exactly as the picker's
                        // own selected chip does. It used to be a hardcoded #05140a - the DARK
                        // theme's ink - sitting on the light theme's teal, which measured 3.84:1
                        // and is the same fill-instead-of-ink slip design-plans/20-ui-review.md
                        // found on the macro figures.
                        background: on ? 'var(--seg-on)' : 'var(--surface2)',
                        color: on ? 'var(--seg-on-text)' : 'var(--text2)',
                      }}>
                      {ex ? ex.name : id}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* The way back to the programme as it was written. A written plan is the one thing on this
          screen somebody might be nervous about editing, and knowing the original is one tap away is
          what makes editing it feel allowed at all. */}
      {fromProgramme && (
        <button onClick={() => setConfirmReset(true)} className="w-full text-[12px] mb-4 py-2 text-left" style={{ color: 'var(--link)' }}>
          Start again from {fromProgramme.name} as written
        </button>
      )}

      {/* ---- how many days a week ---------------------------------------------------------------
          The one answer from the build wizard that used to be final. Every other thing on this
          screen can be changed after the fact, and the day count - the answer most likely to go out
          of date, because it is about your week rather than your training - sent you back to build
          the block again from scratch.

          It sits directly above the day cards it adds to and takes from, so the change lands in
          your reading order rather than three screens away, and it behaves like the other change
          control on this page: applied straight away, with a receipt naming every session that
          arrived or left, and one tap to put it back. Nothing here is written until the button at
          the bottom of the page says so. */}
      <Card className="p-4 mb-4">
        <div className="flex items-baseline justify-between gap-2 mb-2">
          <div className="pf text-[11px] uppercase" style={{ color: 'var(--accent-ink)' }}>Days a week</div>
          <div className="text-[11px] tnum" style={{ color: 'var(--muted)' }}>
            {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'} in week {week}
          </div>
        </div>
        <div className="text-[12px] mb-3 leading-snug" style={{ color: 'var(--muted)' }}>
          {Training.prescribesDays(block)
            ? 'The days you have are kept as they are. Going up adds the session this week is missing; going down takes days off the end. Min-max prescribes its own week, so the rest days move with the count.'
            : 'The days you have are kept as they are - same movements, same sets, same weekdays. Going up adds the session this week is missing; going down takes days off the end.'}
          {prog && prog.week > 1 ? ' Weeks you have already trained are left exactly as they were.' : ''}
        </div>
        <Seg value={dayCount} onChange={applyDays} options={[2, 3, 4, 5, 6].map(n => ({ v: n, l: String(n) }))} />
        {/* The receipt. A day count is one tap and up to six weeks of sessions, so "5" going bold is
            not an answer to what just happened to the plan. */}
        {daysResult && (
          <div className="mt-3 pt-3" style={{ borderTop: '2px solid var(--border)' }}>
            <div className="text-[12px] leading-snug" style={{ color: 'var(--text2)' }}>{daysResult.text}</div>
            <Btn kind="ghost" onClick={undoDays} className="w-full mt-2">
              Put it back to {daysResult.was} days
            </Btn>
          </div>
        )}
      </Card>

      {/* Day cards, in the same language as the session screen: the coach's letter code, the
          movement, then sets / reps / tempo on one line. Reading the plan and running the plan
          should not look like two different apps. */}
      {/* Two-up rather than a full-width stack: a session summary is a name, a day and a count -
          three short facts that do not need the whole width - and a five-day block ran five cards
          deep before you reached the save buttons. Tapping either card opens its detail full-width
          below the grid, since a half-width column is nowhere to put a set stepper. */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        {sessions.map(s => {
          const ordered = s.exercises.slice().sort((a, b) => a.order - b.order);
          const log = logBySession[s.id];
          const open = openDay === s.id;
          return (
            <button key={s.id} onClick={() => setOpenDay(open ? null : s.id)}
              className="pixel-box p-3 text-left" style={{ background: open ? 'color-mix(in srgb, var(--accent) 14%, var(--card))' : 'var(--card)' }}>
              <span className="flex items-start justify-between gap-1.5">
                <span className="block text-[13px] font-bold leading-tight">{s.name}</span>
                {log && (comp.openBySession[s.id]
                  ? <span className="shrink-0 pf text-[11px]" style={{ color: 'var(--warn)' }}>Open</span>
                  : <span className="shrink-0 w-5 h-5 flex items-center justify-center" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}><Tick size={10} /></span>)}
              </span>
              <span className="block text-[11px] mt-1.5" style={{ color: 'var(--muted)' }}>
                {WEEKDAYS[s.dayOfWeek] || 'Day ' + (s.dayOfWeek + 1)} · {ordered.length} mv · {ordered.reduce((a, e) => a + e.target.sets, 0)} sets
              </span>
            </button>
          );
        })}
      </div>

      {sessions.filter(s => openDay === s.id).map(s => {
        const base = s.exercises.slice().sort((a, b) => a.order - b.order);
        const byKey = {};
        base.forEach(e => { byKey[e.id] = e; });
        // The drag preview, so the day reshuffles under the finger. It is the saved order otherwise.
        const ordered = dnd.order.map(k => byKey[k]).filter(Boolean);
        const codes = Training.sessionCodes(ordered.map(e => ({ superset: e.supersetGroup || null })));
        const log = logBySession[s.id];
        const open = true;
        return (
          <div key={s.id} className="pixel-box mb-4" style={{ background: 'var(--card)' }}>
            <div className="w-full flex items-center gap-2 p-4 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold leading-tight">{s.name}</span>
                <span className="block text-[11px] mt-2" style={{ color: 'var(--muted)' }}>
                  {WEEKDAYS[s.dayOfWeek] || 'Day ' + (s.dayOfWeek + 1)} · {ordered.length} movements · {ordered.reduce((a, e) => a + e.target.sets, 0)} sets
                </span>
              </span>
              <button onClick={() => setOpenDay(null)} aria-label="Close" className="shrink-0 hit" style={{ color: 'var(--muted2)' }}>
                <Icon.chevron width="16" height="16" style={{ transform: 'rotate(90deg)' }} />
              </button>
            </div>

            {open && (
              <div className="px-4 pb-4">
                {ordered.map((it, ei) => { const rp = dnd.rowProps(it.id); return (
                  <div key={it.id} ref={rp.ref} data-drag-id={rp['data-drag-id']} onPointerDown={rp.onPointerDown} className="py-3"
                    style={Object.assign({ borderTop: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)' }, rp.style)}>
                    <div className="flex items-start gap-2">
                      <DragHandle dnd={dnd} id={it.id} label={(Training.byId(it.exerciseId, t.custom) || {}).name}
                        onTap={() => setPicking({ sessionId: s.id, itemId: it.id })} />
                      <span className="pf text-[11px] shrink-0 mt-0.5 w-6" style={{ color: 'var(--accent-ink)' }}>{codes[ei]}</span>
                      <button onClick={() => setPicking({ sessionId: s.id, itemId: it.id })}
                        aria-label={'Replace ' + ((Training.byId(it.exerciseId, t.custom) || {}).name || 'this movement')}
                        className="flex-1 min-w-0 text-left text-[13px] font-semibold leading-tight">
                        <span className="block min-w-0">
                          <ExerciseName id={it.exerciseId} custom={t.custom} />
                          {it.choice && (
                            <span className="pf text-[11px] uppercase ml-1.5 px-1 py-0.5 align-middle"
                              style={{ border: '1px solid var(--accent)', color: 'var(--accent-ink)', letterSpacing: '0.08em' }}>Your call</span>
                          )}
                          {/* Replaced, and by whose hand. Without this a block you edited three weeks
                              ago reads exactly like one you did not, and the movement the programme
                              actually asked for is nowhere on the screen. */}
                          {it.baseExerciseId && (
                            <span className="block text-[11px] font-normal mt-1" style={{ color: 'var(--muted2)' }}>
                              instead of <ExerciseName id={it.baseExerciseId} custom={t.custom} />
                            </span>
                          )}
                        </span>
                      </button>
                      <button onClick={() => removeItem(s.id, it.id)} aria-label="Remove" className="px-1 text-[15px] shrink-0" style={{ color: 'var(--muted2)' }}>&times;</button>
                    </div>
                    <div className="flex items-center gap-2 mt-2" style={{ paddingLeft: 84 }}>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => setSets(s.id, it.id, -1)} className="pixel-box w-7 h-7 text-[13px]" style={{ background: 'var(--surface2)' }}>-</button>
                        <div className="w-14 text-center text-[11px] tnum" style={{ color: 'var(--muted)' }}>{it.target.sets} sets</div>
                        <button onClick={() => setSets(s.id, it.id, 1)} className="pixel-box w-7 h-7 text-[13px]" style={{ background: 'var(--surface2)' }}>+</button>
                      </div>
                      <div className="flex-1 flex items-baseline justify-end gap-3 text-[11px] tnum" style={{ color: 'var(--muted)' }}>
                        <span>{Training.repLabel(it.target)} reps</span>
                        <span>{it.target.tempo || '2010'} tempo</span>
                      </div>
                    </div>
                  </div>
                ); })}
                <div className="text-[11px] mt-3 leading-snug" style={{ color: 'var(--muted2)' }}>
                  Hold a movement and drag it to reorder it, in every week from this one. Tap a movement to replace it, wherever it appears in the block{prog && prog.week > 1 ? '. Weeks you have trained stay as they were' : ''}.
                </div>
                <button onClick={() => setPicking({ sessionId: s.id })} className="pixel-box w-full h-11 text-[12px] mt-2" style={{ background: 'var(--surface2)' }}>+ Add movement</button>
                {/* A session with a log against it used to lose this button altogether, which meant
                    the one screen that could put you back into a session you had walked out of was
                    the one screen that hid the way in. Started-and-not-finished carries on; finished
                    can be run again, and says so rather than pretending it cannot be. */}
                {onStart && (
                  <button onClick={() => { if (dirty) save(false, true); onStart(s, block); }} className="pixel-btn w-full h-12 font-bold mt-2" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
                    {!log ? 'Start this session' : liveLog(log, Store.todayISO()) ? 'Carry on with it' : log.dateISO === Store.todayISO() ? 'Open today\u2019s session' : 'Do this session again'}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Sharing publishes ONE WEEK, not your logged sessions and nothing about you. Worth saying
          plainly right next to the switch, because "share my block" could reasonably be read as
          "share my training diary". */}
      <button onClick={() => setShare(!share)} className="w-full flex items-center justify-between gap-3 pixel-box p-4 mb-4 text-left" style={{ background: 'var(--card)' }}>
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold">Share this programme</span>
          <span className="block text-[12px] mt-0.5 leading-snug" style={{ color: 'var(--muted)' }}>
            Puts the plan in the library for other members to run. Your sessions, weights and name stay private.
          </span>
        </span>
        <span className="pf text-[11px] px-3 py-2 shrink-0" style={{ background: share ? 'var(--accent)' : 'var(--surface3)', color: share ? 'var(--on-accent)' : 'var(--muted)', border: '2px solid var(--border)' }}>
          {share ? 'ON' : 'OFF'}
        </span>
      </button>

      {/* ---- the commit, in the flow at the end of the block rather than floating over it ----
          A pinned bar is right for a screen with one action and a short page. This screen is neither:
          it is a block you read down - name, volume, every day - and deciding at the end is the whole
          shape of it. Pinned, the loudest thing on screen was permanently "Start it now" sitting on
          top of the block you had not finished reading, and because the bar reserved no space it
          covered the last day card as well.

          Two exits on a new block, because building one and beginning one are separate decisions:
          keeping it is the quieter of the two and sits on the left. */}
      <div className="mt-5">
        {isNew ? (
          <div className="flex gap-2">
            <button onClick={() => save(true)} className="pixel-box flex-1 h-14 text-[12.5px]" style={{ background: 'var(--surface2)' }}>
              Save for later
            </button>
            <button onClick={() => save(false)} className="pixel-btn flex-1 h-14 font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              Start it now
            </button>
          </div>
        ) : (
          <button onClick={() => save(false)} className="pixel-btn w-full h-14 font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            Save changes
          </button>
        )}
        <div className="text-[11px] mt-2 leading-snug" style={{ color: 'var(--muted)' }}>
          {isNew
            ? 'Saving for later puts it on your shelf without starting it. Nothing is running until you say so.'
            : 'Changes apply to the weeks you have not trained yet. Sessions you already logged stay as they were.'}
        </div>
      </div>

      {confirmLeave && (
        <ConfirmDialog title={isNew ? 'Throw this programme away?' : 'Leave without saving?'}
          body={isNew
            ? 'It has not been saved yet, so leaving loses it. "Save for later" puts it on your shelf without starting it.'
            : 'The changes you have made to this programme have not been written yet. Leaving now loses them.'}
          confirmLabel={isNew ? 'Throw it away' : 'Discard changes'} confirmKind="danger"
          onConfirm={onBack} onClose={() => setConfirmLeave(false)} />
      )}

      {/* Deleting is not one of the two things above, so it does not sit against them: a tap that
          lands one row low on "Save changes" must not find "Delete". Ruled off and quiet, at the end. */}
      {!isNew && (
        <div className="mt-8 pt-4 text-center" style={{ borderTop: '2px solid var(--border)' }}>
          <button onClick={() => setConfirmDelete(true)} className="py-2 text-[12px]" style={{ color: 'var(--danger)' }}>Delete this programme</button>
        </div>
      )}

      {picking && (() => {
        const s0 = picking.itemId && (block.sessions || []).filter(x => x.id === picking.sessionId)[0];
        const row = (s0 && (s0.exercises || []).filter(x => x.id === picking.itemId)[0]) || null;
        const sameDay = s0 ? (s0.exercises || []).map(x => x.exerciseId) : [];
        return (
          <ExercisePicker db={db} update={update}
            title={row ? 'Replace movement' : 'Add a movement'}
            basedOn={row ? row.exerciseId : null}
            offer={row ? Training.replacementsFor(row, {
              style: block.style, custom: t.custom,
              equipment: t.prefs.equipment, dislikes: t.prefs.dislikes,
              currentExerciseIds: sameDay,
            }) : null}
            onPick={(id) => (row ? replaceItem(picking.sessionId, picking.itemId, id) : addItem(picking.sessionId, id))}
            onClose={() => setPicking(null)} />
        );
      })()}
      {confirmDelete && <ConfirmDialog title="Delete this programme?" body="The sessions you already logged are kept. Only the plan goes."
        onConfirm={remove} onClose={() => setConfirmDelete(false)} />}
      {confirmReset && fromProgramme && (
        <ConfirmDialog title={'Back to ' + fromProgramme.name + '?'}
          body="Every change you have made to this programme goes, and it comes back exactly as the programme is written. Nothing that is saved or logged is touched."
          confirmLabel="Start again" confirmKind="danger"
          onConfirm={resetToProgramme} onClose={() => setConfirmReset(false)} />
      )}
      {confirmSwitch && (() => {
        const prog = Training.blockProgress(confirmSwitch, Store.todayISO());
        return (
          <ConfirmDialog
            title={'You are on week ' + prog.week + ' of ' + confirmSwitch.weeks}
            body={'"' + confirmSwitch.name + '" has not finished yet. Four weeks is about the shortest run that tells you whether something is working, so it is usually worth seeing out. Start this one instead?'}
            confirmLabel="Start the new one" confirmKind="primary"
            onConfirm={() => { skipSwitchCheck.current = true; setConfirmSwitch(null); setTimeout(() => save(false), 0); }}
            onClose={() => setConfirmSwitch(null)} />
        );
      })()}
    </div>
  );
}

/* ---- what is in a session, and how to change it, before you commit to it -----------------------
   Tapping a day used to drop you straight into the player, which STARTS a session: it stamps a start
   time, and from the second visit onwards the app treats it as one you are part-way through. Most
   taps are not that. They are "what am I doing tonight", asked on the bus, and the answer should not
   begin a workout. So the tap opens the plan and Start begins it.

   This screen is now also where you CHANGE it. Until it was, altering the week meant one of two bad
   options: start the session you did not want to start yet and swap the movement inside it, leaving
   a phantom half-finished session behind, or go two hops into the block editor, which asks a
   different question entirely (it edits the four-week programme, not this Thursday).

   Rearranging the week ahead is a weekly, casual, low-stakes act. The gym is shut, a machine is
   taken, your Wednesday moved. It belongs here, in the place people already look, and not behind a
   mode switch: every row opens its own menu, which is the same gesture the session player uses for
   the same job, so the plan and the running of it stay one app.

   Scope. Sets, reps, order, add and remove change THIS session, which is this week's copy, and the
   screen says so. A swap is the one edit likely to be permanent (a grip that suits you better, a
   machine your gym does not have), so it asks the same question the player asks, with the same
   words and the same reach count. */
function SessionPreview({ db, update, showToast, session, block, onBack, onStart }) {
  useBackClose(onBack);
  const t = tdb(db);
  const units = t.prefs.units;
  // The room you train in. Its machines are shown in place of the plan's, without touching the plan.
  const gymNow = currentGym(db);
  const [menuFor, setMenuFor] = useState(null);   // item id whose options sheet is open
  const [tuning, setTuning] = useState(null);     // item id whose sets/reps editor is open
  const [tuneScope, setTuneScope] = useState('today');
  const [tuneSnap, setTuneSnap] = useState(null);
  function openTuning(itemId) {
    setTuneScope('today');
    setTuneSnap(block ? Training.targetSnapshot(block, live.id, itemId, live.week || 1) : null);
    setTuning(itemId);
  }
  const [picking, setPicking] = useState(null);   // { mode: 'add' } | { mode: 'swap', itemId }
  const [dayPick, setDayPick] = useState(false);
  const [swapScope, setSwapScope] = useState(null);
  const [undo, setUndo] = useState(null);         // the last removal, restorable for as long as you stay
  // Read the session back off the block on every render, so an edit shows immediately rather than
  // this screen holding a copy that drifts away from what was saved.
  const live = block ? ((block.sessions || []).filter(s => s.id === session.id)[0] || session) : session;
  const items = Training.sessionItems(live);
  const codes = Training.sessionCodes(items);
  const sets = items.reduce((a, e) => a + (e.target.sets || 0), 0);
  const mins = sessionMins(items, t.prefs.restSec);
  // The most recent log against this session, and whether it is one you are still IN. The screen
  // used to take any log at all as "carry on where you left off" and then hand you a brand-new empty
  // session for today, because the runner only ever resumes a log from today. Two different things,
  // said as two different things.
  const log = t.logs.filter(l => l.sessionId === live.id).slice().sort((a, b) => (a.dateISO < b.dateISO ? 1 : -1))[0];
  const openNow = liveLog(log, Store.todayISO());              // started today, not finished
  const sameDay = !!(log && log.dateISO === Store.todayISO()); // today's, finished or not: the button edits it
  const prog = block ? Training.blockProgress(block, Store.todayISO()) : null;
  const editable = !!(block && update);
  const asWrittenRef = block && block.sourceRef && block.sourceRef.kind === 'programme' ? Training.programmeOf(block.sourceRef.name) : null;
  const asWritten = !!(asWrittenRef && asWrittenRef.namesAsWritten);

  // Every edit goes through here: find this session inside the stored block and mutate it in place.
  // Training owns what the edit MEANS (ordering, clamping, whether a superset survives); this only
  // owns finding the right row and saying what happened.
  function edit(fn, say) {
    if (!editable) return;
    trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === block.id)[0];
      if (!b) return;
      const s = (b.sessions || []).filter(x => x.id === live.id)[0];
      if (s) fn(s, b);
    });
    if (say && showToast) showToast(say);
  }

  // Rows are picked up and put down where you want them. The order on screen is the order the session
  // runs in, so what you drag is what you will do. A superset pair moves as one.
  const dnd = useDragList({
    ids: items.map(it => it.id),
    onDrop: (id, to) => edit(s => Training.moveExerciseTo(s, id, to)),
    unitOf: (id) => (items.filter(x => x.id === id)[0] || {}).supersetGroup || null,
    disabled: !editable || !!menuFor || !!tuning || !!picking || !!swapScope || dayPick,
  });

  function removeItem(itemId) {
    const row = items.filter(x => x.id === itemId)[0];
    const ex = row && Training.byId(row.exerciseId, t.custom);
    // Keep the whole row, not just its id: putting it back has to restore its sets, reps and place
    // in the order, or "undo" is a word for something else.
    setUndo(row ? { row: JSON.parse(JSON.stringify(row)), at: items.indexOf(row) } : null);
    edit(s => Training.removeExerciseFromSession(s, itemId));
    if (showToast) showToast((ex ? ex.name : 'Movement') + ' taken out. Tap undo below to put it back.');
  }
  function undoRemove() {
    if (!undo) return;
    const ex = Training.byId(undo.row.exerciseId, t.custom);
    edit(s => {
      const list = Training.sessionItems(s);
      list.splice(Math.min(undo.at, list.length), 0, undo.row);
      list.forEach((e, i) => { e.order = i; });
      s.exercises = list;
    });
    setUndo(null);
    // Replace the "taken out, tap undo" toast rather than leaving it up: it is still on screen at
    // this point and it now describes the opposite of what is true.
    if (showToast) showToast((ex ? ex.name : 'It') + ' is back where it was.');
  }
  // Every argument is passed in rather than read off state, because the sheet that calls this closes
  // itself first: reaching back for `picking.itemId` afterwards would find it already cleared.
  function doSwap(itemId, fromId, exId, scope) {
    edit((s, b) => {
      // The row that was tapped, across the weeks ahead - not every row holding the same movement.
      // Same reason as the block screen: a day can write the same lift twice, and a split can write
      // the same day twice.
      if (scope === 'block') Training.swapSlotInBlock(b, live.id, itemId, exId, prog ? prog.week : 1);
      else {
        const it = (s.exercises || []).filter(x => x.id === itemId)[0];
        if (it) Training.replaceExercise(it, exId);
      }
    });
    const to = Training.byId(exId, t.custom);
    if (showToast) showToast(scope === 'block' ? 'Swapped for the rest of the programme.' : (to ? to.name : 'Swapped') + ' for this session.');
  }

  // Answering an "or" line from the session screen. From this week on, and every day that shares the
  // question, because that is what the author asked - see Training.applyChoiceFrom.
  function pickChoice(it, exId) {
    if (!it || !it.choice) return;
    edit((s, b) => { Training.applyChoiceFrom(b, it.choice.key, exId, live.week || 1); });
    const to = Training.byId(exId, t.custom);
    if (showToast) showToast((to ? to.name : 'That') + ' from now on. Switch back here any time.');
  }

  const item = menuFor ? items.filter(x => x.id === menuFor)[0] : null;
  const itemIndex = item ? items.indexOf(item) : -1;
  const itemEx = item ? Training.byId(item.exerciseId, t.custom) : null;
  const tuneRow = tuning ? items.filter(x => x.id === tuning)[0] : null;

  // One body, wherever a movement lives, so a main lift opened as a full card and an accessory read
  // as a single line still say the same things about themselves in the same words.
  function movementBody(it, code) {
    // The machine this LINE is done on here (Training.stationFor), not just the movement's.
    const useId = block ? Training.stationFor(block, it, gymNow, t.custom).id : Training.atGym(it.exerciseId, gymNow, t.custom);
    const ex = Training.byId(useId, t.custom);
    // A grip you have never used has no history of its own, and a blank row on the way into a
    // session is worse than useless when the number you want is sitting under the movement it
    // came from. Borrowed numbers say whose they are; the personal best stays per lift.
    const ref = Training.lastReference(t.logs, useId, Store.todayISO(), t.custom);
    const last = ref && ref.best;
    const refFrom = ref && ref.borrowed ? (Training.byId(ref.fromId, t.custom) || {}).name : null;
    return (
      <>
        <span className="pf text-[11px] shrink-0 w-6 mt-0.5" style={{ color: 'var(--accent-ink)' }}>{code}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold leading-tight">{Training.lineTitle(block, it, t.custom, useId)}</span>
          {useId !== it.exerciseId && ex && Training.lineTitle(block, it, t.custom, useId) !== ex.name && (
            <span className="block text-[12px] mt-0.5 truncate" style={{ color: 'var(--text2)' }}>{gymNow ? 'At ' + gymNow.name : 'Yours'} · {ex.name}</span>
          )}
          <span className="block text-[11px] tnum mt-1" style={{ color: 'var(--muted)' }}>
            {Training.setsLabel(it.target)} x {Training.repLabel(it.target)} &middot; {it.target.rir} RIR
            {it.target.tempo ? ' · ' + it.target.tempo + ' tempo' : ''}
          </span>
          {useId !== it.exerciseId && (
            <span className="block text-[11px] mt-0.5" style={{ color: 'var(--muted2)' }}>
              for {(Training.byId(it.exerciseId, t.custom) || {}).name || 'the plan'}, at {gymNow.name}
            </span>
          )}
          {/* What you did last time is the number you actually want before you set off. */}
          {it.baseExerciseId && (
            <span className="block text-[11px] mt-0.5" style={{ color: 'var(--muted2)' }}>
              instead of {(Training.byId(it.baseExerciseId, t.custom) || {}).name || 'what the plan said'}
            </span>
          )}
          {last && last.weightKg > 0 && (
            <span className="block text-[11px] tnum mt-0.5" style={{ color: 'var(--muted2)' }}>
              {refFrom ? 'On ' + refFrom + ' ' : 'Last time '}
              {toDisplayWeight(last.weightKg, units)}{unitLabel(units)} x {last.repsAtBest}
              {refFrom ? ' · new to this one' : ''}
            </span>
          )}
        </span>
      </>
    );
  }
  // The one-line form an accessory takes: name, and its prescription as a chip. Eight heavy boxed
  // cards read as eight decisions; five accessory ROWS read as a list you skim once and trust, which
  // is closer to how anybody actually treats the last five things on a leg day.
  function accessoryRow(it) {
    const useId = block ? Training.stationFor(block, it, gymNow, t.custom).id : Training.atGym(it.exerciseId, gymNow, t.custom);
    const title = Training.lineTitle(block, it, t.custom, useId);
    const station = useId !== it.exerciseId ? Training.byId(useId, t.custom) : null;
    return (
      <span className="flex items-center justify-between gap-3 min-w-0 flex-1">
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-semibold">{title}</span>
          {/* The machine this line is done on here, when it is not the plan's own movement. */}
          {station && station.name !== title && (
            <span className="block text-[12px] mt-0.5 truncate" style={{ color: 'var(--text2)' }}>{gymNow ? 'At ' + gymNow.name : 'Yours'} · {station.name}</span>
          )}
        </span>
        <span className="pf text-[11px] tnum shrink-0 px-2 py-1" style={{ border: '2px solid var(--border)', background: 'var(--surface2)' }}>
          {Training.setsLabel(it.target)} x {Training.repLabel(it.target)}
        </span>
      </span>
    );
  }

  return (
    <div className="fade-in pb-2">
      <SubHeader back={onBack} backLabel="Train" title={live.name} />
      <div className="text-[13px] mb-1" style={{ color: 'var(--muted)', fontWeight: 600 }}>
        {live.focus ? live.focus + ' · ' : ''}{prog ? 'Week ' + prog.week + ' of ' + block.weeks : 'Tonight'}
      </div>
      <div className="text-[12px] mb-4 tnum" style={{ color: 'var(--muted)' }}>
        {items.length} movements &middot; {sets} sets &middot; about {mins} min
        {live.deload ? ' · deload week' : ''}
      </div>

      {/* The day, and a tap to move it, as one line under the header rather than its own tappable
          panel above the content people came to read. Real weeks do not run in order: the gym is
          shut, Wednesday moved, legs went to Thursday. Moving it changes THIS week only, because
          every week carries its own copy. */}
      {editable && (
        <div className="text-[12px] mb-4" style={{ color: 'var(--muted)' }}>
          {WEEKDAYS_FULL[live.dayOfWeek] || 'Not set'} · this week only ·{' '}
          <button onClick={() => setDayPick(true)} className="hit" style={{ color: 'var(--link)' }}>move ›</button>
        </div>
      )}

      {/* Said once, before the gym, so the question on the cards is not a surprise. */}
      {!log && block && (() => {
        const n = Training.stationQuestions(block, live, gymNow, t.custom, t.prefs.stationSkips);
        return n > 0 ? (
          <div className="text-[13px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
            {n === 1 ? 'One machine' : n + ' machines'} to pick at the gym: the workout asks which one you use, once, so your numbers stay on the same machine.
          </div>
        ) : null;
      })()}
      {log && (
        <Card className="p-4 mb-4" style={{ background: 'color-mix(in srgb, var(--good) 12%, var(--surface2))' }}>
          <div className="text-[12px] leading-snug">
            You logged this one {relativeDay(log.dateISO, Store.todayISO()).toLowerCase()}, {(log.sets || []).filter(s => s.done).length} sets.{' '}
            {openNow
              ? 'It is still open, so this picks up exactly where you left off.'
              : sameDay
                ? 'Opening it again goes back into today\u2019s session, so you can correct it or add to it.'
                : 'Starting it now logs a new session against today. To change that one, open it from History.'}
          </div>
        </Card>
      )}

      {/* The page's one action, above the fold. It used to sit below every movement card, so on an
          eight-movement day you scrolled the whole session to reach the button that starts it - the
          thing most people open this screen to do. */}
      <button onClick={onStart} className="pixel-btn w-full h-14 font-bold mb-5" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
        <Icon.play width="16" /> {openNow ? 'Carry on with it' : sameDay ? 'Open today\u2019s session' : log ? 'Do it again' : 'Start ' + live.name.split(' - ')[0]}
      </button>

      {/* ONE list, in the order the session runs. It used to be split into main lifts and accessories,
          which is a tidy picture of the session and not the session: an accessory you had put first
          still sat under the heading for the heavy ones, so what you saw was not the order you were
          trying to change. Heavy lifts keep their full row and accessories their one line, in
          whatever order they actually fall. */}
      {(() => {
        const byId = {};
        items.forEach(it => { byId[it.id] = it; });
        const shown = dnd.order.map(id => byId[id]).filter(Boolean);
        // Lettered by where the row is NOW, so the codes follow it as it moves under your finger.
        const live = Training.sessionCodes(shown.map(it => ({ superset: it.supersetGroup || null })));
        return (
          <Card className="p-0 mb-3 overflow-hidden">
            {shown.map((it, i) => {
              const ex = Training.byId(it.exerciseId, t.custom);
              // A plan written by somebody else is listed the way they wrote it: every line one row,
              // name and sets, in order, the heavy lifts no different from the rest. Our own plans
              // keep the full card for a main lift.
              const acc = asWritten || Training.roleOf(ex) === 'accessory';
              const name = ex ? ex.name : 'this movement';
              const body = acc
                ? <><span className="pf text-[11px] shrink-0 w-6" style={{ color: 'var(--accent-ink)' }}>{live[i]}</span>{accessoryRow(it)}</>
                : movementBody(it, live[i]);
              const rule = i ? { borderTop: '2px solid var(--border)' } : null;
              if (!editable) {
                return <div key={it.id || i} className="px-4 py-3 flex items-start gap-3" style={rule}>{body}</div>;
              }
              const rp = dnd.rowProps(it.id);
              // An "or" line carries its options on the row, so the call is made here, on the way
              // into the session, rather than three screens back in the builder.
              const toggle = it.choice ? <ChoiceToggle item={it} custom={t.custom} onPick={(id) => pickChoice(it, id)} /> : null;
              return (
                <div key={it.id || i} ref={rp.ref} data-drag-id={rp['data-drag-id']} onPointerDown={rp.onPointerDown}
                  style={Object.assign({ background: 'var(--card)' }, rp.style, rule)}>
                  <div className="flex items-stretch">
                    <button onClick={() => { if (dnd.justDropped()) return; setMenuFor(it.id); }}
                      aria-label={'Change ' + name}
                      className={'flex-1 min-w-0 text-left pl-4 py-3 flex gap-3 ' + (acc ? 'items-center' : 'items-start')}>
                      {body}
                    </button>
                    <DragHandle dnd={dnd} id={it.id} label={name} onTap={() => setMenuFor(it.id)} />
                  </div>
                  {toggle && <div className="pl-[52px] pr-4 pb-3 -mt-1">{toggle}</div>}
                </div>
              );
            })}
          </Card>
        );
      })()}

      {editable && (
        <>
          <button onClick={() => setPicking({ mode: 'add' })} className="pixel-box w-full h-11 text-[12px] mb-3" style={{ background: 'var(--surface2)' }}>
            + Add a movement
          </button>
          {/* Undo lives on the screen rather than inside a toast that has already slid away. Taking a
              movement out is the one edit here that loses work, and the toast is gone in five seconds. */}
          {undo && (
            <button onClick={undoRemove} className="pixel-box w-full h-11 text-[12px] mb-3"
              style={{ background: 'color-mix(in srgb, var(--accent) 14%, var(--surface2))', color: 'var(--accent-ink)' }}>
              Undo: put {(Training.byId(undo.row.exerciseId, t.custom) || {}).name || 'it'} back
            </button>
          )}
          {/* Name the gesture. A chevron says "this opens something", never "this is how you change
              it", and the whole point of the screen is lost on somebody who does not tap a row. */}
          <div className="text-[11px] leading-snug mb-4 text-center" style={{ color: 'var(--muted)' }}>
            {log
              ? 'Tap a movement to change it, or hold and drag to reorder. You already logged this one, so edits change the plan for the week rather than what you did.'
              : 'Hold a movement and drag it to reorder, or grab the dots. Tap one to replace it, change its sets and reps or take it out. Everything saves as you go, applies to this week, and none of it starts a session.'}
          </div>
        </>
      )}

      {/* One movement's options. Same sheet, same order, same words as the session player's, because
          it is the same job asked in a different room. */}
      {item && (
        <ActionSheet kicker="Movement" title={itemEx ? itemEx.name : 'This movement'} onClose={() => setMenuFor(null)}
          actions={[
            { label: 'Replace it', sub: 'Something else that trains the same thing', onClick: () => setPicking({ mode: 'swap', itemId: item.id }) },
            { label: 'Sets and reps', sub: Training.setsLabel(item.target) + ' x ' + Training.repLabel(item.target) + ' at ' + item.target.rir + ' RIR', onClick: () => openTuning(item.id) },
            {
              label: item.supersetGroup ? 'Break the superset' : 'Superset with the next one',
              sub: item.supersetGroup ? 'Do it on its own again' : (items[itemIndex + 1] && !items[itemIndex + 1].supersetGroup
                ? 'Back to back with ' + ((Training.byId(items[itemIndex + 1].exerciseId, t.custom) || {}).name || 'the next movement')
                : 'Nothing free to pair it with'),
              disabled: !item.supersetGroup && !(items[itemIndex + 1] && !items[itemIndex + 1].supersetGroup),
              onClick: () => edit(s => Training.toggleSuperset(s, item.id)),
            },
            // keepOpen: reordering is the one thing here you do several times in a row, and closing
            // the sheet after each step would make moving the last movement to the top fifteen taps.
            { label: 'Move up', sub: itemIndex <= 0 ? 'Already first' : 'Above ' + ((Training.byId((items[itemIndex - 1] || {}).exerciseId, t.custom) || {}).name || 'the one before'),
              disabled: itemIndex <= 0, keepOpen: true, onClick: () => edit(s => Training.moveExercise(s, item.id, -1)) },
            { label: 'Move down', sub: itemIndex >= items.length - 1 ? 'Already last' : 'Below ' + ((Training.byId((items[itemIndex + 1] || {}).exerciseId, t.custom) || {}).name || 'the next one'),
              disabled: itemIndex < 0 || itemIndex >= items.length - 1, keepOpen: true, onClick: () => edit(s => Training.moveExercise(s, item.id, 1)) },
            { label: 'Move to the top', disabled: itemIndex <= 0, keepOpen: true, onClick: () => edit(s => Training.moveExerciseTo(s, item.id, 0)) },
            { label: 'Move to the bottom', disabled: itemIndex < 0 || itemIndex >= items.length - 1, keepOpen: true, onClick: () => edit(s => Training.moveExerciseTo(s, item.id, items.length)) },
            { label: 'Take it out', danger: true, sub: 'You can undo this', onClick: () => removeItem(item.id) },
          ]} />
      )}

      {tuneRow && (() => {
        const canScope = !!(tuneSnap && tuneSnap.length > 1);
        const plan = tuneSnap && tuneSnap[0] ? tuneSnap[0].target : null;
        const reach = canScope ? tuneSnap.map(x => x.sessionId).filter((x, i, a) => a.indexOf(x) === i).length : 0;
        return (
          <TargetSheet row={tuneRow} name={(Training.byId(tuneRow.exerciseId, t.custom) || {}).name}
            scope={tuneScope} reach={reach} todayLabel="This session only"
            keeps={plan ? Training.setsLabel(plan) + ' × ' + Training.repLabel(plan) : null}
            onScope={canScope ? (v) => {
              setTuneScope(v);
              edit((s, b) => {
                if (v === 'rest') Training.setTargetInBlock(b, s.id, tuneRow.id, tuneRow.target, s.week || 1);
                else { Training.restoreTargets(b, tuneSnap.filter(x => !(x.sessionId === s.id && x.itemId === tuneRow.id))); }
              });
            } : null}
            onChange={patch => edit((s, b) => {
              const nt = Training.setExerciseTarget(s, tuneRow.id, patch);
              if (canScope && tuneScope === 'rest' && nt) Training.setTargetInBlock(b, s.id, tuneRow.id, nt, s.week || 1);
            })}
            onClose={() => { setTuning(null); setTuneSnap(null); }} />
        );
      })()}

      {picking && (
        <ExercisePicker db={db} update={update}
          title={picking.mode === 'swap' ? 'Replace movement' : 'Add a movement'}
          basedOn={picking.mode === 'swap' ? (items.filter(x => x.id === picking.itemId)[0] || {}).exerciseId : null}
          offer={picking.mode === 'swap' ? Training.replacementsFor(items.filter(x => x.id === picking.itemId)[0] || {}, {
            style: block && block.style, custom: t.custom,
            equipment: t.prefs.equipment, dislikes: t.prefs.dislikes,
            currentExerciseIds: items.map(x => x.exerciseId),
          }) : null}
          onPick={(exId) => {
            if (picking.mode === 'add') {
              const id = exId + '_' + trainUid();
              edit(s => Training.addExerciseToSession(s, exId, t.custom, id));
              setPicking(null);
              // Straight to how many sets of it: the count it arrives with is our guess, not yours.
              openTuning(id);
              return;
            }
            const row = items.filter(x => x.id === picking.itemId)[0];
            setPicking(null);
            if (!row) return;
            // A swap changes this session for certain. Whether it should change the REST of the block
            // is a different question and only the person knows the answer: a machine being busy is
            // this week, a grip that suits you better is the rest of it. Asked once, and only when
            // there is genuinely more than one session it could touch.
            const reach = block ? Training.slotReach(block, live.id, row.id, prog ? prog.week : 1) : 1;
            const offer = gymOffer(gymNow, row.exerciseId, exId, t.custom);
            if (reach > 1 || offer) setSwapScope({ exId, reach, itemId: row.id, fromId: row.exerciseId, offer });
            else doSwap(row.id, row.exerciseId, exId, 'session');
          }}
          onClose={() => setPicking(null)} />
      )}

      {swapScope && (() => {
        const from = Training.byId(swapScope.fromId, t.custom);
        const to = Training.byId(swapScope.exId, t.custom);
        const sc = swapScope;
        return (
          <ActionSheet kicker="Replace" title={(to ? to.name : 'That') + ' instead of ' + (from ? from.name : 'it')}
            onClose={() => setSwapScope(null)}
            actions={[
              { label: 'Just this session', sub: 'The rest of the programme keeps ' + (from ? from.name : 'the original'),
                onClick: () => doSwap(sc.itemId, sc.fromId, sc.exId, 'session') },
              sc.offer && { label: 'Always at ' + gymNow.name,
                sub: 'Any plan that asks for ' + (from ? from.name : 'it') + ' gets ' + (to ? to.name : 'this') + ' here. The programme itself is not changed.',
                onClick: () => {
                  rememberAtGym(update, gymNow.id, sc.fromId, sc.exId);
                  if (showToast) showToast((to ? to.name : 'It') + ' is your ' + (from ? from.name : 'machine') + ' at ' + gymNow.name + ' now.');
                } },
              sc.reach > 1 && { label: 'The rest of the programme',
                sub: 'Changes ' + sc.reach + ' sessions from this week on. Weeks you have trained stay as they were.',
                onClick: () => doSwap(sc.itemId, sc.fromId, sc.exId, 'block') },
            ]} />
        );
      })()}

      {dayPick && (
        <ActionSheet kicker="Move to" title={'Which day is ' + live.name + '?'} onClose={() => setDayPick(false)}
          actions={WEEKDAYS_FULL.map((label, d) => {
            const also = block && prog ? Training.sessionsOnDay(block, prog.week, d, live.id) : [];
            return {
              label,
              sub: d === live.dayOfWeek ? 'Where it is now' : (also.length ? also.join(' and ') + ' ' + (also.length === 1 ? 'is' : 'are') + ' also on this day' : null),
              onClick: () => {
                edit(s => Training.setSessionDay(s, d));
                if (showToast) showToast(live.name + ' moved to ' + label + ' this week.');
              },
            };
          })} />
      )}
    </div>
  );
}

/* The prescription, as numbers you can change, and HOW FAR the change reaches.
 *
 * Steppers rather than free text, because each number's range is narrow and known. The rep range
 * also has the common ranges as one tap each, since "make this 10-15 for a while" is the usual edit
 * and two steppers is four to eight taps to say it.
 *
 * `onScope` turns on the question every edit here really carries: just this session, or this line
 * for the rest of the programme. It is a segmented control at the top rather than a question after
 * the fact, so the person sees what an edit will touch before making it, and switching back to
 * "Today only" puts the rest of the programme back exactly as it was (the caller keeps a snapshot).
 */
const REP_PRESETS = [[5, 8], [6, 10], [8, 12], [10, 15], [12, 20]];
function TargetSheet({ row, name, onChange, onClose, scope, onScope, reach, todayLabel, keeps }) {
  const t = row.target || {};
  const Stepper = ({ label, value, sub, onMinus, onPlus, atMin, atMax }) => (
    <div className="flex items-center gap-3" style={{ minHeight: 64, borderBottom: '1px solid var(--hairline)' }}>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px]" style={{ fontWeight: 600 }}>{label}</span>
        {sub && <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{sub}</span>}
      </span>
      <button type="button" onClick={onMinus} disabled={atMin} aria-label={'Fewer ' + label.toLowerCase()}
        className="pixel-box w-11 h-11 text-[17px] shrink-0" style={{ background: 'var(--card)', opacity: atMin ? 0.4 : 1, fontWeight: 700 }}>−</button>
      <span className="pf text-[16px] tnum w-10 text-center shrink-0" aria-live="polite">{value}</span>
      <button type="button" onClick={onPlus} disabled={atMax} aria-label={'More ' + label.toLowerCase()}
        className="pixel-box w-11 h-11 text-[17px] shrink-0" style={{ background: 'var(--card)', opacity: atMax ? 0.4 : 1, fontWeight: 700 }}>+</button>
    </div>
  );
  return (
    <Sheet title="Sets and reps" onClose={onClose} z={86}>
      <div className="text-[13px]" style={{ color: 'var(--muted)' }}>{name || 'This movement'}</div>

      {onScope && (
        <div>
          <Seg value={scope} onChange={onScope}
            options={[{ v: 'today', l: todayLabel || 'Today only' }, { v: 'rest', l: 'Rest of programme' }]} />
          <div className="text-[13px] leading-snug mt-2" style={{ color: 'var(--muted)' }}>
            {scope === 'rest'
              ? 'This line in ' + (reach || 1) + (reach === 1 ? ' session' : ' sessions') + ', from this week on. Weeks you have trained stay as they were.'
              : 'Only this session changes.' + (keeps ? ' The programme keeps ' + keeps + '.' : '')}
          </div>
        </div>
      )}

      <div>
        <div className="text-[15px] mb-2" style={{ fontWeight: 700 }}>Rep range</div>
        <div className="grid gap-1.5" role="radiogroup" aria-label="Common rep ranges" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
          {REP_PRESETS.map(([lo, hi]) => {
            const on = t.repLow === lo && t.repHigh === hi;
            return (
              <button key={lo + '-' + hi} type="button" role="radio" aria-checked={on} onClick={() => onChange({ repLow: lo, repHigh: hi })}
                className="pixel-box text-[13px] tnum" style={{
                  minHeight: 44, fontWeight: 600,
                  background: on ? 'var(--seg-on)' : 'var(--card)', color: on ? 'var(--seg-on-text)' : 'var(--text)',
                }}>{lo}–{hi}</button>
            );
          })}
        </div>
        <Stepper label="Reps from" value={t.repLow} sub="The bottom of the range"
          atMin={t.repLow <= Training.REPS_MIN} atMax={t.repLow >= Training.REPS_MAX}
          onMinus={() => onChange({ repLow: t.repLow - 1 })} onPlus={() => onChange({ repLow: t.repLow + 1 })} />
        <Stepper label="Reps to" value={t.repHigh} sub="The top: hit it on every set and the weight goes up"
          atMin={t.repHigh <= Training.REPS_MIN} atMax={t.repHigh >= Training.REPS_MAX}
          onMinus={() => onChange({ repHigh: t.repHigh - 1 })} onPlus={() => onChange({ repHigh: t.repHigh + 1 })} />
      </div>

      <div>
        <Stepper label="Sets" value={t.sets}
          sub={t.setsOptional ? 'Plus ' + t.setsOptional + ' optional' : null}
          atMin={t.sets <= Training.SETS_MIN} atMax={t.sets >= Training.SETS_MAX}
          onMinus={() => onChange({ sets: t.sets - 1 })} onPlus={() => onChange({ sets: t.sets + 1 })} />
        {/* Two steppers where a movement runs a pair, one where it does not. A block written to take
            its LAST set to failure and the ones before it a rep short cannot say so through a single
            number. */}
        {t.rirLast == null ? (
          <Stepper label="Reps in reserve" value={t.rir} sub="Reps you leave in the tank"
            atMin={t.rir <= 0} atMax={t.rir >= Training.RIR_MAX}
            onMinus={() => onChange({ rir: t.rir - 1 })} onPlus={() => onChange({ rir: t.rir + 1 })} />
        ) : (
          <React.Fragment>
            <Stepper label="In reserve, earlier sets" value={t.rir} sub={t.sets > 1 ? 'Reps left on the sets before the last' : 'Not used: this is one set'}
              atMin={t.rir <= 0} atMax={t.rir >= Training.RIR_MAX}
              onMinus={() => onChange({ rir: t.rir - 1 })} onPlus={() => onChange({ rir: t.rir + 1 })} />
            <Stepper label="In reserve, last set" value={t.rirLast} sub={t.rirLast === 0 ? 'To failure' : 'Reps left when it ends'}
              atMin={t.rirLast <= 0} atMax={t.rirLast >= Training.RIR_MAX}
              onMinus={() => onChange({ rirLast: t.rirLast - 1 })} onPlus={() => onChange({ rirLast: t.rirLast + 1 })} />
          </React.Fragment>
        )}
      </div>

      {/* Every tap above is already written, so the button is a way out, not a Save. */}
      <div>
        <Btn className="w-full" onClick={onClose}>Done</Btn>
        <div className="text-[12px] text-center mt-2" style={{ color: 'var(--muted)' }}>Saved as you change it.</div>
      </div>
    </Sheet>
  );
}

// ---- your blocks ------------------------------------------------------------------------------
// Every block you have ever made. This screen was missing, and its absence was a one-way door:
// the home tab only ever shows the block that is RUNNING, saving a new one archives the rest out of
// sight, and nothing anywhere opened the editor on a saved block, so BlockBuilder's "Delete this
// block" button could not be reached at all. A block built by mistake was permanent. Editing and
// deleting are the same screen because they answer the same question: this one is wrong, now what.
/* ---- WHICH DAYS YOU TRAIN ---------------------------------------------------------------------
 * The plan says what to train and how hard. It has never had a right to say WHEN, and until now it
 * said so anyway: a four-day block landed on Monday to Thursday because that is what the array index
 * did, and somebody who works Tuesdays or plays five-a-side on Thursday had no way to say so short of
 * moving one session, one week at a time, from inside the builder.
 *
 * So this is the one screen in the module that is purely about your calendar. It changes nothing
 * about the programme: same sessions, same order, same volume. What it changes is the gap between
 * them, and that gap is the only thing about a weekday that training cares about - which is why the
 * screen says so out loud rather than implying that Tuesday is a leg day.
 *
 * It writes through `Training.reschedule`, which reaches every week of the block. Setting it on the
 * week in front of you only would undo itself the moment the week turned over, which is the opposite
 * of answering "I train Mondays".
 */
/* ---- Your kit: fill a programme's slots before the first session ----------------------------------
 * design-plans/39-pick-your-kit.md. A written plan that says "Incline press" has asked a question,
 * and this is where it is answered: after "When do you start?", before "Which days?". It only exists
 * for a programme that has slots, and it cannot be skipped - a skipped slot is a machine nobody
 * chose, which is the bug this replaces - so it is made cheap instead: anything answered before is
 * already filled ("usual"), and a gym with only one of the options fills that slot itself ("gym").
 *
 * `fresh` is the step in the start flow (Next goes to the days). Without it this is My programme's
 * Your kit page: same rows, every pick saved as it is made, changing the weeks still to come.
 */
function KitStep({ db, update, showToast, block, fresh, onBack, onNext }) {
  const t = tdb(db);
  const gym = currentGym(db);
  const live = (t.blocks || []).filter(b => b.id === block.id)[0] || block;
  const rows = Training.blockSlots(live, t.custom);
  const [open, setOpen] = useState(null);
  const today = Store.todayISO();
  const pg = Training.blockProgress(live, today);
  const fromWeek = !fresh && pg && !pg.notStarted && !pg.done ? pg.week : 1;
  const left = rows.filter(r => !r.answered).length;
  function pick(key, id, remember) {
    trainUpdate(update, (tr) => {
      const b = tr.blocks.filter(x => x.id === live.id)[0];
      if (b) Training.fillSlot(b, key, id, { fromWeek: fromWeek, by: 'you' });
      if (remember) tr.prefs = Object.assign({}, tr.prefs, { kit: Object.assign({}, tr.prefs.kit, { [key]: id }) });
    });
  }
  const openRow = rows.filter(r => r.key === open)[0] || null;
  const tag = (r) => r.by === 'last' ? 'last time' : r.by === 'memory' ? 'usual' : r.by === 'gym' ? 'only one here' : null;
  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title="Your kit" />
      <p className="text-[15px] leading-snug mb-5">
        {fresh
          ? (left === 0 && rows.some(r => r.by === 'last')
            ? 'What you used last time is filled in. Keep it, or tap a line to pick something else.'
            : live.name + ' leaves ' + rows.length + ' lines up to you. Pick them now, or at the gym the first time each one comes up. Either way it is set for the rest of the programme until you change it.')
          : 'What you use for each of the lines ' + live.name + ' leaves up to you. A change applies from ' + (fromWeek > 1 ? 'week ' + fromWeek : 'the start') + ' on.'}
      </p>

      <Section title={fresh ? 'Pick one for each' : 'Your picks'} right={left ? left + ' to pick' : 'All set'} className="mb-5">
        {rows.map(r => (
          <Row key={r.key} title={r.name} sub={slotWhere(r)} onClick={() => setOpen(r.key)}
            aria-label={r.name + ': ' + (r.answered ? Training.slotKit(r.key, r.exerciseId, t.custom) : 'not picked yet')}
            value={r.answered
              ? <span className="text-right">
                  <span className="block" style={{ color: 'var(--text)', fontWeight: 600 }}>{Training.slotKit(r.key, r.exerciseId, t.custom)}</span>
                  {tag(r) && <span className="block text-[12px]" style={{ color: 'var(--muted)', fontWeight: 400 }}>{tag(r)}</span>}
                </span>
              : <span style={{ color: 'var(--link)', fontWeight: 600 }}>Choose</span>} />
        ))}
      </Section>

      {fresh && (
        <>
          <Btn className="w-full" onClick={onNext}>Next: your days</Btn>
          <div className="text-[12px] mt-3 leading-snug" style={{ color: 'var(--muted)' }}>
            {left > 0
              ? 'The ' + left + ' you leave will be asked at the gym, the first time each comes up. '
              : ''}
            Picks fill in by themselves the next time a programme asks the same thing.
          </div>
        </>
      )}

      {openRow && (
        <SlotSheet db={db} update={update} slot={openRow} where={slotWhere(openRow)} gym={gym}
          current={openRow.answered ? openRow.exerciseId : null}
          onPick={(id, remember) => pick(openRow.key, id, remember)} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/* Your week IS the picker (design: Train: programmes and community, screen 5, reworked).
 *
 * Seven rows, Monday to Sunday, each holding its session or "Rest". You put a session on a day by
 * moving it there: drag it by the grip, or tap it and then tap the day. Landing on a rest day moves
 * it; landing on another session swaps the two. That one gesture answers both questions the screen
 * has ever asked - which days you train AND which session goes on which of them - where the earlier
 * versions split them: seven buttons per session (fiddly), then tap-your-days with the sessions
 * poured in in order (no say over which went where).
 *
 * The drag shows its outcome live: the week is redrawn as it would be if you let go here, so a swap
 * is visible before it happens. Tap-then-tap is the same move without a gesture, and the grip's
 * arrow keys move a session a day earlier or later, so nothing here is drag-only.
 */
function weekMove(ds, i, d) {
  const from = ds[i];
  if (from === d) return ds;
  const n = ds.slice();
  ds.forEach((x, j) => { if (j !== i && x === d) n[j] = from; });
  n[i] = d;
  return n;
}

function ScheduleDays({ db, update, showToast, block, fresh, onBack }) {
  const today = Store.todayISO();
  const rows = Training.scheduleOf(block, today);
  const need = rows.length;
  const [dows, setDows] = useState(() => rows.map(r => r.dayOfWeek));
  const [held, setHeld] = useState(null);          // tap-to-move: the session picked up
  const [drag, setDrag] = useState(null);          // { i, over } while a drag is live
  const dragRef = useRef(null);
  const stopDrag = useRef(null);
  const droppedAt = useRef(0);
  const dayEls = useRef({});
  useEffect(() => () => { if (stopDrag.current) stopDrag.current(); }, []);

  // A written programme's own week IS the recommendation, session for session.
  const prog = block.sourceRef && block.sourceRef.kind === 'programme' ? Training.programmeOf(block.sourceRef.name) : null;
  const written = prog && prog.template.length === need ? prog.template.map(d => d.dayOfWeek) : null;
  const recommended = written || Training.recommendedDows(block, need);
  const ownCadence = Training.prescribesDays(block);
  const dirty = dows.some((d, i) => d !== rows[i].dayOfWeek);
  const isRecommended = dows.every((d, i) => d === recommended[i]);
  const shown = drag ? weekMove(dows, drag.i, drag.over) : dows;
  const restCount = 7 - new Set(shown).size;
  const doubled = shown.filter((d, i) => shown.indexOf(d) !== i).length;

  const label = (r) => r.name.split(' - ')[0];
  const focusOf = (r) => r.focus || ((block.sessions || []).filter(x => x.id === r.id || x.name === r.name)[0] || {}).focus || null;

  function moveTo(i, d) {
    if (d < 0 || d > 6) return;
    setDows(ds => weekMove(ds, i, d));
    setHeld(null);
  }
  function dayAt(y) {
    let best = null, gap = Infinity;
    for (let d = 0; d < 7; d++) {
      const el = dayEls.current[d];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const g = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (g < gap) { gap = g; best = d; }
    }
    return best;
  }
  function startDrag(i, e) {
    if (e.button != null && e.button !== 0) return;
    e.stopPropagation();
    if (stopDrag.current) stopDrag.current();
    const home = dows[i];
    dragRef.current = { i, over: home };
    setDrag(dragRef.current);
    let lastY = e.clientY;
    const move = (ev) => {
      lastY = ev.clientY;
      const d = dayAt(lastY);
      if (d != null && dragRef.current && d !== dragRef.current.over) {
        // Only a real drag puts down a session picked up by a tap. Clearing it on the press itself
        // meant tapping a held session to put it back down picked it straight up again.
        setHeld(null);
        dragRef.current = { i, over: d };
        setDrag(dragRef.current);
      }
    };
    // Once the finger is ours the page must not scroll out from under it (same reason as useDragList).
    const block = (ev) => { if (ev.cancelable) ev.preventDefault(); };
    const scroller = setInterval(() => {
      const dy = lastY < 140 ? -12 : lastY > window.innerHeight - 130 ? 12 : 0;
      if (dy) { window.scrollBy(0, dy); move({ clientY: lastY }); }
    }, 16);
    const prevSel = document.body.style.userSelect;
    function clean() {
      clearInterval(scroller);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('touchmove', block);
      document.body.style.userSelect = prevSel;
      stopDrag.current = null;
    }
    function finish(commit) {
      clean();
      const st = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (commit && st && st.over !== home) { droppedAt.current = Date.now(); moveTo(st.i, st.over); }
    }
    const up = () => finish(true);
    const cancel = () => finish(false);
    stopDrag.current = () => finish(false);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', block, { passive: false });
    document.body.style.userSelect = 'none';
    try { if (navigator.vibrate) navigator.vibrate(10); } catch (_) {}
  }
  function tapSession(i) {
    if (Date.now() - droppedAt.current < 400) return;   // the click that ends a drag is not a tap
    setHeld(h => (h === i ? null : i));
  }

  function save() {
    if (dirty) {
      trainUpdate(update, (tr) => {
        const b = tr.blocks.filter(x => x.id === block.id)[0];
        if (b) Training.reschedule(b, dows, today);
      });
    }
    showToast && showToast(fresh ? 'Your programme is ready. First session is waiting.' : 'Your week is set.');
    onBack();
  }

  const heldName = held != null ? label(rows[held]) : null;
  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title={fresh ? 'Which days?' : 'Your training days'} />
      <p className="text-[15px] leading-snug mb-5">
        Drag each session to the day you want it, or tap it and then tap a day. Drop it on a rest day
        to move it there, or on another session to swap them.
      </p>

      {held != null && (
        <div className="flex items-center gap-3 px-3 mb-2 text-[13px]" role="status"
          style={{ minHeight: 44, background: 'var(--sunk)' }}>
          <span className="min-w-0 flex-1">Moving <b>{heldName}</b>. Tap the day it goes on.</span>
          <button onClick={() => setHeld(null)} className="shrink-0" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>Cancel</button>
        </div>
      )}

      <Section title="Your week" right={restCount + ' rest day' + (restCount === 1 ? '' : 's')} className="mb-4">
        {WEEKDAYS.map((dow, d) => {
          const here = shown.map((x, i) => (x === d ? i : -1)).filter(i => i !== -1);
          const isTarget = drag && drag.over === d;
          const holdingHere = held != null && dows[held] === d;
          // While a session is picked up, every other day is a place to put it.
          const dropAction = held != null && !holdingHere
            ? (dows.indexOf(d) === -1 ? 'Move here' : 'Swap')
            : null;
          const dayLabel = <span className="text-[13px] w-9 shrink-0" style={{ color: 'var(--muted)', fontWeight: 600 }}>{dow}</span>;
          const rowStyle = {
            minHeight: 56, borderBottom: '1px solid var(--hairline)',
            background: isTarget ? 'color-mix(in srgb, var(--accent) 14%, var(--card))' : null,
            transition: 'background 120ms',
          };
          if (dropAction) {
            return (
              <button key={d} ref={el => { dayEls.current[d] = el; }} data-day={d} onClick={() => moveTo(held, d)}
                aria-label={(dropAction === 'Swap' ? 'Swap ' + heldName + ' with ' + here.map(i => label(rows[i])).join(' and ') + ' on ' : 'Move ' + heldName + ' to ') + WEEKDAYS_FULL[d]}
                className="w-full flex items-center gap-3 text-left" style={rowStyle}>
                {dayLabel}
                {here.length
                  ? <span className="text-[15px] min-w-0 truncate" style={{ fontWeight: 600 }}>{here.map(i => label(rows[i])).join(' + ')}</span>
                  : <span className="text-[15px]" style={{ color: 'var(--muted)' }}>Rest</span>}
                <span className="ml-auto shrink-0 text-[13px]" style={{ color: 'var(--link)', fontWeight: 600 }}>{dropAction}</span>
              </button>
            );
          }
          return (
            <div key={d} ref={el => { dayEls.current[d] = el; }} data-day={d} className="flex items-center gap-3" style={rowStyle}>
              {dayLabel}
              {here.length ? (
                <div className="flex-1 min-w-0 flex flex-col gap-1 py-1">
                  {here.map(i => {
                    const r = rows[i];
                    const lifted = (drag && drag.i === i) || held === i;
                    return (
                      <div key={r.id || i} className="pixel-box flex items-center min-w-0" style={{
                        background: lifted ? 'var(--seg-on)' : 'var(--card)',
                        color: lifted ? 'var(--seg-on-text)' : 'var(--text)',
                        transform: drag && drag.i === i ? 'translateX(6px)' : null,
                      }}>
                        <button type="button" onPointerDown={(e) => startDrag(i, e)} onClick={() => tapSession(i)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowUp') { e.preventDefault(); moveTo(i, dows[i] - 1); }
                            else if (e.key === 'ArrowDown') { e.preventDefault(); moveTo(i, dows[i] + 1); }
                          }}
                          aria-label={'Move ' + label(r) + ', on ' + WEEKDAYS_FULL[d] + '. Drag to a day, tap then tap a day, or use the up and down arrow keys.'}
                          className="shrink-0 flex items-center justify-center"
                          style={{ touchAction: 'none', minWidth: 44, minHeight: 44, cursor: 'grab' }}>
                          <Grip color={lifted ? 'var(--seg-on-text)' : 'var(--muted2)'} />
                        </button>
                        <button type="button" onClick={() => tapSession(i)} aria-pressed={held === i}
                          className="flex-1 min-w-0 text-left pr-3 truncate text-[15px]" style={{ minHeight: 44, fontWeight: 600, color: 'inherit' }}>
                          {label(r)}
                          {focusOf(r) ? <span style={{ opacity: 0.7, fontWeight: 400 }}> · {focusOf(r)}</span> : null}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span className="text-[15px]" style={{ color: 'var(--muted)' }}>Rest</span>
              )}
            </div>
          );
        })}
      </Section>

      {doubled > 0 && (
        <div className="text-[13px] mb-3 leading-snug" style={{ color: 'var(--warn-ink)' }}>
          Two sessions share a day. That is allowed, but it is a long day and anything trained twice gets no gap.
        </div>
      )}

      {!isRecommended && (
        <button onClick={() => { setDows(recommended.slice()); setHeld(null); }} className="w-full text-[13px] mb-2" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
          {written || ownCadence ? 'Back to the week this plan is written for' : 'Use the week we recommend'}
        </button>
      )}
      <div className="text-[12px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
        {written
          ? 'This programme is written around ' + recommended.slice().sort((x, y) => x - y).map(d => WEEKDAYS[d]).join(', ') + '. Move and swap sessions to suit your week.'
          : ownCadence
          ? 'This plan is written around ' + recommended.slice().sort((x, y) => x - y).map(d => WEEKDAYS[d]).join(', ') + ': training everything to failure needs the day off in the middle. You can still move it.'
          : 'We suggest ' + recommended.slice().sort((x, y) => x - y).map(d => WEEKDAYS[d]).join(', ') + ': a break in the middle of the week rather than every rest day stacked at the end of it.'}
      </div>

      {/* On a brand new programme this is the way OUT, so confirming the default is always a real
          answer. On one already running there is nothing to commit until something changes. */}
      <Btn className="w-full" onClick={save} disabled={!dirty && !fresh}
        style={!dirty && !fresh ? { background: 'var(--sunk)', color: 'var(--muted)' } : null}>
        {fresh ? 'Start ' + block.name : dirty ? 'Save these days' : 'Nothing to change'}
      </Btn>
      <div className="text-[12px] mt-3 leading-snug" style={{ color: 'var(--muted)' }}>
        This sets every week of {block.name}. To move one session in one week only, open that day from
        the week and change it there.
      </div>
    </div>
  );
}
