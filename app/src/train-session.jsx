/* ---- train session ----------------------------------------------------------------------
 * running a session, and everything you reach for while you are in one
 *
 * Part of the Train module, which was one 6,200-line file. The sources have no imports:
 * build.mjs concatenates them in the order given by app/src/manifest.json and hands the lot
 * to Babel, so everything here shares one scope with the rest of the app. Function
 * declarations hoist across the whole bundle, which is why these files can call each other
 * freely; module-level `const` does not, so anything declared with one has to appear before
 * the code that reads it AT MODULE SCOPE. Nothing here does, but that is the rule.
 * ------------------------------------------------------------------------------------- */
// an edge case, so jumping around has to stay a single tap.
//
// Everything else here exists because it removes a real friction: set types so the volume maths is
// honest, supersets because most real programmes have them, a plate calculator so nobody does
// arithmetic under a loaded bar, warm-up suggestions, and a rest timer that behaves.
const SET_TYPES = [
  { v: 'work', label: '', full: 'Working set' },
  { v: 'warmup', label: 'W', full: 'Warm-up' },
  { v: 'drop', label: 'D', full: 'Drop set' },
  { v: 'failure', label: 'F', full: 'To failure' },
];
const SET_TYPE_TONE = { work: null, warmup: 'var(--warn)', drop: 'var(--carb-ink)', failure: 'var(--danger)' };

/* Where to go once a movement is finished: the next one with work left in it, wrapping to the start.
 *
 * NOT the next one along. Sessions get done out of order - a rack is busy, so you take the accessory
 * first, or you jump to the thing by the door before somebody else does - and advancing blindly to
 * `from + 1` lands you on a card of ticks you already filled, with the movement you actually have
 * left further down and nothing saying so. Wraps because "out of order" cuts both ways: finish the
 * fourth movement first and everything still to do is ABOVE you.
 *
 * Its own function so the rule can be tested. Inside the tick handler it sits behind a 450ms timer
 * that lets the tick animation land, and a timer is not where a decision should be kept. */
/* One movement's logged sets, written the way a lifter writes them.
 *
 * Set by set it came out as "62.5kg x 10 · 62.5kg x 10 · 62.5kg x 9 · 62.5kg x 9", which says the
 * weight four times to tell you one thing: you did 62.5 for 10, 10, 9 and 9. Straight sets are the
 * normal case, so the normal case was the longest possible way of putting it - and length is what
 * broke the receipt row it sat in. Runs at the same weight collapse to one weight and their reps;
 * a change of weight starts a new run, because that IS the news.
 *
 * `fmt` formats a weight, so the caller keeps ownership of units.
 */
function setsSummary(sets, fmt) {
  const runs = [];
  (sets || []).forEach(s => {
    // Rounded to the precision the receipt prints at. Strict float equality split a run whose two
    // weights differed in the last decimal - a pound entry round-tripped through the converter - and
    // then printed both halves identically, so the grouping looked broken.
    const kg = +s.weightKg > 0 ? Math.round(+s.weightKg * 100) / 100 : 0;
    const reps = s.reps == null ? '\u2013' : s.reps;
    const last = runs[runs.length - 1];
    if (last && last.kg === kg) last.reps.push(reps);
    else runs.push({ kg: kg, reps: [reps] });
  });
  return runs.map(r => (r.kg > 0 ? fmt(r.kg) : 'BW') + ' \u00d7 ' + r.reps.join(', ')).join(' \u00b7 ');
}

/* Work still to do is every set but a warm-up and an optional set nobody has ticked. An optional
   row (the third of a "2-3 sets" line) counts once it is done and is invisible to every count until
   then, so a movement whose two sets are in reads as finished. */
function isWorkRow(s) {
  return (s.type || 'work') !== 'warmup' && !(s.optional && !s.done);
}

/* One logged set against the same set last time. Heavier or more reps at the same weight is ahead;
   a lighter set is only ahead if its estimated 1RM is (twelve at 40 beats six at 45, nine does not).
   `fmt` formats a weight for this movement's machine. Returns null with nothing to compare. */
function vsLastTime(s, fmt) {
  const lt = s && s.lastTime;
  if (!lt || !(+lt.reps > 0) || !s.done || !(+s.reps > 0)) return null;
  const w = +s.weightKg || 0, lw = +lt.weightKg || 0, r = +s.reps, lr = +lt.reps;
  if (Math.abs(w - lw) < 0.01) {
    if (r > lr) return { tone: 'ahead', text: '+' + (r - lr) + (r - lr === 1 ? ' rep' : ' reps') + ' on last time' };
    if (r === lr) return { tone: 'level', text: 'Matched last time' };
    return { tone: 'behind', text: 'Last time ' + (lw > 0 ? fmt(lw) : 'BW') + ' × ' + lr };
  }
  if (w > lw && r >= lr) return { tone: 'ahead', text: '+' + fmt(Math.round((w - lw) * 100) / 100) + ' on last time' };
  const e = (kg, reps) => kg * (1 + reps / 30);
  const ahead = w > 0 && lw > 0 && e(w, r) > e(lw, lr) * 1.005;
  return { tone: ahead ? 'ahead' : 'behind', text: 'Last time ' + (lw > 0 ? fmt(lw) : 'BW') + ' × ' + lr };
}
// The movement so far, in one line, for the place the pre-lift coaching note used to be.
function soFarLine(work, fmt) {
  const cmp = work.filter(x => x.done).map(x => vsLastTime(x, fmt || String)).filter(Boolean);
  if (!cmp.length) return null;
  const n = cmp.length, a = cmp.filter(c => c.tone === 'ahead').length, lv = cmp.filter(c => c.tone === 'level').length;
  if (a === n) return { ahead: true, text: n === 1 ? 'Ahead of last time on that set.' : (n === 2 ? 'Both sets so far' : 'All ' + n + ' sets so far') + ' ahead of last time.' };
  if (a > 0) return { ahead: true, text: a + ' of ' + n + ' sets so far ahead of last time.' };
  if (lv === n) return { ahead: false, text: 'Level with last time so far.' };
  return { ahead: false, text: 'Under last time so far. Some days are like that.' };
}

function nextUnfinished(items, from) {
  const n = (items || []).length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (i === from) break;
    const it = items[i];
    // WORK sets only. Warm-up rows are rarely ticked, so counting them left every movement somebody
    // had added a warm-up to reading as unfinished for ever - and sent both the auto-advance and the
    // rest bar's "next" button to a card of green ticks, which is the exact failure this exists to
    // prevent.
    if (it && it.sets && it.sets.some(s => !s.done && isWorkRow(s))) return i;
  }
  return -1;
}

/* `onExit` steps OUT of the session and leaves it open, so the tab can offer it straight back.
   `onFinish` ends it. Two different things, and until now one control did both: leaving threw away
   the record that you were mid-session, which is why walking out to check a macro felt identical to
   giving up on the workout. Everything that genuinely ends a session calls onFinish; everything
   that just leaves the screen calls onExit. */
/* A key for every row that stays the same when the row moves. Rows were keyed by movement and POSITION,
   so reordering remounted every card from the first change down: the open one lost its focus and its
   half-typed weight, and a drag had nothing steady to hold on to. Ephemeral - never written to the
   log, and the plan's own `id` (which ties a logged set to its line) is not touched. */
function withKeys(rows) {
  rows.forEach(it => { if (!it._k) it._k = trainUid(); });
  return rows;
}

function SessionPlayer({ db, update, showToast, sessionId, blockId, freeform, openLogId, onExit, onFinish, onFocusMode, gym }) {
  const t = tdb(db);
  // How long to rest after a set: your own standard when you have set one in Train settings, and
  // otherwise what the plan wrote on the line.
  const restFor = (tg) => (+t.prefs.restSec > 0 ? +t.prefs.restSec : ((tg && tg.restSec) || 120));
  const today = Store.todayISO();
  const units = t.prefs.units;
  const block = blockId ? t.blocks.filter(b => b.id === blockId)[0] : null;
  const session = block && sessionId ? (block.sessions || []).filter(s => s.id === sessionId)[0] : null;
  // How this block is meant to be run. On the min-max style there is nothing to leave in the tank,
  // so the screen stops asking for it and starts saying the opposite; and next week's numbers come
  // off the top set rather than off a reps-in-reserve estimate nobody can give at failure anyway.
  const style = Training.styleOf(block && block.style);
  const preOpts = { style: block && block.style };
  // What each movement's own machine shows (kg, lb, a pin, plates a side), at THIS gym. Progression,
  // the weight box and every weight printed for a movement read it, so a 10lb stack is never told to
  // go up 2.5kg and a pin number is never added up as a mass.
  // A spec saved a moment ago is not in `db` until the update lands, but the very next write to the
  // log needs it, or a set typed after switching to pins would be filed as kilograms.
  const specNow = useRef({});
  const specOf = (exId) => specNow.current[exId] || Training.loadSpecFor(exId, { gym: gym, custom: t.custom, prefs: t.prefs });
  const preFor = (exId) => Object.assign({}, preOpts, { spec: specOf(exId) });
  const wStr = (kg, exId) => machineStr(kg, specOf(exId), units);

  // Which log this screen is writing to. Opened from History it is a NAMED one, which is what makes
  // a session from three weeks ago something you can go back into and correct rather than a receipt
  // you can only delete. Opened the ordinary way it is today's log for this session, if there is
  // one, which is how coming back to a session you walked out of resumes it.
  const opened = openLogId ? t.logs.filter(l => l.id === openLogId)[0] : null;
  // Today's log for this session, if there is one: reopening a planned session on the day you ran it
  // is editing that session, not starting a second copy of it. An EMPTY session is the exception -
  // it has no plan to be the same session as, so once one has been finished a new one is a new one
  // rather than the morning's reopening itself.
  const mine = (l) => (sessionId ? l.sessionId === sessionId : (!l.sessionId && !l.endedAt));
  const existing = opened
    || t.logs.filter(l => mine(l) && l.dateISO === today)[0]
    // Still open from last night. `sessionOpen` owns the rule, so the runner, the tab and the
    // history screen all agree on when a session that crossed midnight is still the session.
    || t.logs.filter(l => mine(l) && liveLog(l, today))[0];
  const [logId] = useState(() => (existing ? existing.id : trainUid()));
  // The day the WORK happened, which is only today for a session being run now. Editing Tuesday's
  // session on Friday must not move Tuesday's sets to Friday: every write, every record check and
  // the sign-off all read this rather than the clock.
  const dateISO = existing ? (existing.dateISO || today) : today;
  // Editing a session that is over, as opposed to running one. A session that started last night and
  // is still going is on yesterday's date and is emphatically not being edited after the fact, so it
  // is the log being FINISHED that decides this rather than the date on it.
  const past = dateISO !== today && !liveLog(existing, today);
  // A session you are standing in keeps the phone awake. Editing one from last week does not need to.
  useWakeLock(!past && t.prefs.keepAwake !== false);
  const [items, setItems] = useState(() => withKeys((function () {
    if (existing) {
      // Reopening a session you already started. Two things used to go missing here, and both of
      // them read as "the app lost my plan".
      //
      // The target was set to null outright, so every header fell back to its "- reps" placeholder
      // and the RIR vanished: the prescription disappeared the moment you came back to the session.
      // The plan is still on the block, so it is read back off it rather than stored twice.
      //
      // And sets were regrouped by EXERCISE, so a day that programmes the same movement twice (a
      // heavy T-bar row and a back-off T-bar row is the ordinary case) came back as one merged
      // movement with both sets under it and one of the two prescriptions gone. Logs written from
      // now on carry the item they belong to; older ones fall back to the old grouping, which is
      // exactly as right as it ever was.
      //
      // And `lastTime` was not rebuilt at all. It is not stored on the log - it is worked out from
      // your history when the session is first laid out - so coming back to a session lost every
      // weight placeholder and every "same as last time" the runner leans on. That is backwards:
      // resuming is the NORMAL way to be in a session, because a phone locks itself between sets,
      // and the state you spend an hour in was the state with the least help in it.
      //
      // Keyed by the LINE, not by the movement. A day that programmes the same movement twice - a
      // heavy row and a back-off row, the ordinary case - would otherwise hand both lines the same
      // list of last week's sets, so the back-off row came back holding the heavy row's weights.
      // Once a tick writes that number into the log (see toggleDone) it stops being a wrong
      // placeholder and becomes wrong data feeding next week's progression.
      const lastFor = {};
      (existing.sets || []).forEach(sx => {
        const key = sx.itemId || sx.exerciseId;
        if (lastFor[key] !== undefined) return;
        // Strictly BEFORE the day being edited, not merely "not that day". Correcting Tuesday's
        // session on Friday was taking Thursday's sets as "last time" and, with the carry-over,
        // writing a later workout backwards into an earlier one.
        const on = existing.dateISO || today;
        const hist = Training.exerciseHistory(t.logs, sx.exerciseId).filter(h => h.dateISO < on);
        const prevDay = hist.length ? hist[hist.length - 1] : null;
        const prevLog = prevDay
          ? t.logs.filter(l => l.dateISO === prevDay.dateISO && l.id !== existing.id)[0]
          : null;
        const rows = prevLog ? (prevLog.sets || []) : [];
        // Prefer the same LINE of that session where the log carries item ids; fall back to the
        // movement for logs written before they existed.
        const byItem = rows.filter(r => r.itemId && sx.itemId && r.itemId === sx.itemId
          && r.done && (!r.type || r.type === 'work'));
        lastFor[key] = byItem.length ? byItem
          : rows.filter(r => r.exerciseId === sx.exerciseId && r.done && (!r.type || r.type === 'work'));
      });
      const order = [], byKey = {};
      (existing.sets || []).forEach(s => {
        const key = s.itemId || s.exerciseId;
        if (!byKey[key]) { byKey[key] = { exerciseId: s.exerciseId, itemId: s.itemId || null, sets: [] }; order.push(key); }
        const prevList = lastFor[key] || [];
        // Indexed by WORK set, because that is what `prevList` holds. Counting every row instead put
        // a movement with three warm-ups three places past the end of the list, so all three of its
        // work sets fell back to last week's final set - the light one on any top-set scheme.
        const workSoFar = byKey[key].sets.filter(x => (x.type || 'work') !== 'warmup').length;
        const prev = (s.type || 'work') === 'warmup' ? null
          : (prevList[workSoFar] || prevList[prevList.length - 1]);
        byKey[key].sets.push(Object.assign({}, s, {
          // A set logged before sets had ids stays without one. Minting one now would give the same
          // set two different ids on two devices that both resumed the session, and the merge would
          // keep both.
          id: s.id || null,
          lastTime: s.lastTime || (prev ? { weightKg: +prev.weightKg || 0, reps: +prev.reps || 0 } : null),
        }));
      });
      const planned = (session && session.exercises) || [];
      const used = {};
      const resumed = order.map(key => {
        const g = byKey[key];
        // Match the logged group back to its line in the plan: by item id when the log has one, and
        // otherwise by the first unused line for that movement, so two T-bar rows take one each
        // rather than both claiming the first.
        let e = g.itemId ? planned.filter(x => x.id === g.itemId)[0] : null;
        if (!e) e = planned.filter(x => x.exerciseId === g.exerciseId && !used[x.id])[0];
        if (e) used[e.id] = 1;
        const saved = (existing.itemTargets || {})[g.itemId] || null;
        // Did this line get swapped after the session started? The plan row and the log disagree
        // about the movement exactly when it did.
        const same = !!e && e.exerciseId === g.exerciseId;
        return {
          id: (e && e.id) || g.itemId || null,
          exerciseId: g.exerciseId,
          // The plan first, because that is the live prescription and it may have been edited since.
          // What was saved with the session covers what the plan cannot: a movement added on the day,
          // and a freeform session, which has no plan behind it at all.
          target: (e && e.target) || saved,
          sets: g.sets, note: null,
          superset: (e && e.supersetGroup) || null,
          // Everything the plan knows about this line, carried through the resume. Without it a
          // session picked up halfway offered no substitutions, no way back to the movement the plan
          // asked for, and no technique on the last set - on the sessions somebody is most likely to
          // be standing in a gym looking at.
          // Only when the plan row and the logged row are the same MOVEMENT. They part company the
          // moment somebody swaps one just for the day: the log remembers what was actually lifted
          // and the plan still says what was written, and pinning one's substitutions and coaching
          // note onto the other would attribute an author's words to a movement they never chose.
          // The technique is the exception, because it belongs to the slot rather than to whatever
          // is filling it - a line written to finish with a drop set still does.
          alts: same ? (e.alts || null) : null, choice: same ? (e.choice || null) : null,
          slot: e ? Training.lineSlot(block, e) : null,
          planNote: same ? (e.planNote || null) : null,
          technique: (e && e.technique) || null,
          warmups: e && e.warmups != null ? e.warmups : null,
          baseExerciseId: same ? (e.baseExerciseId || null) : (e ? e.exerciseId : null),
          basePlanNote: same ? (e.basePlanNote || null) : (e && e.planNote) || null,
          // The author's name for the line, and whether what was logged is this gym's machine for
          // it. A resumed session dropped both, so his line read as our movement's name, and an
          // answer to "which machine here?" had no line to be kept against: it was said, never
          // stored, and asked again on every set.
          sourceName: (e && e.sourceName) || null,
          gymMapped: !!e && !same && block ? Training.stationFor(block, e, gym, t.custom).id === g.exerciseId : false,
          station: !!e && !same && block && Training.stationFor(block, e, gym, t.custom).id === g.exerciseId ? Training.stationFor(block, e, gym, t.custom).by : null,
          _planAt: e ? (e.order != null ? +e.order : planned.indexOf(e)) : null,
        };
      });
      /* In the plan's order. The log's set order is the order rows were first WRITTEN, which is not
         the session's: a swap writes the new movement's rows at the end, and a sync can bring back
         rows in another order again, so a session picked up after either came back shuffled - the
         rear-delt row and the curl ahead of the fly. A line added on the day has no place in the plan
         and stays just behind the line it followed. */
      let at = -1;
      resumed.forEach((r, i) => { if (r._planAt != null && r._planAt >= 0) at = r._planAt; else r._planAt = at + (i + 1) / 1000; });
      resumed.sort((a, b) => a._planAt - b._planAt);
      resumed.forEach(r => { delete r._planAt; });
      return resumed;
    }
    if (!session) return [];
    // The gym's own machines go in before anything is worked out from the rows, so the sets are
    // prefilled from what you did on THAT machine last time, not from the generic one on the plan.
    return Training.applyGym((session.exercises || []).slice().sort((a, b) => a.order - b.order), gym, t.custom, block).map(e => {
      const pre = Training.prefillSets(e, t.logs, t.custom, preFor(e.exerciseId));
      return { id: e.id || null, exerciseId: e.exerciseId, target: e.target, sets: pre.sets, note: coachNote(pre), swap: pre.stalled ? e.exerciseId : null,
        choice: e.choice || null, alts: e.alts || null, technique: e.technique || null, planNote: e.planNote || null,
        slot: Training.lineSlot(block, e),
        // What the plan asked for before anybody replaced it, so the picker can offer the way back
        // from inside the gym as well as from the plan.
        baseExerciseId: e.baseExerciseId || null, basePlanNote: e.basePlanNote || null,
        // The author's own name for the line, shown while it is still his movement (lineTitle).
        sourceName: e.sourceName || null, gymMapped: !!e.gymMapped, station: e.station || null,
        warmups: e.warmups == null ? null : e.warmups, superset: e.supersetGroup || null };
    });
  })()));
  const [focus, setFocus] = useState(0);
  /* Two refs on the open movement, because "have I lost it" and "take me back to it" are different
     questions about different boxes. The rows are what you LOSE - the card's last hundred pixels are
     a note field and three tools, and counting those as the movement being visible means the bar
     stays quiet at exactly the moment every row has gone. The card is where you want to be RETURNED
     to: land on the rows and you arrive with the movement's name, its prescription and half its sets
     already scrolled past above you. */
  const openRowsRef = useRef(null);
  const openCardRef = useRef(null);
  const barRef = useRef(null);   // the session bar, so the observer measures the chrome rather than assuming it
  const [openOffScreen, setOpenOffScreen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [slotFor, setSlotFor] = useState(null);   // index of the movement whose kit is being changed
  // The Sets and reps sheet: how far an edit reaches, and the plan's lines as they were when it opened,
  // so switching back to "Today only" undoes "Rest of programme" exactly.
  const [targetScope, setTargetScope] = useState('today');
  const [targetSnap, setTargetSnap] = useState(null);
  function openTarget(ii) {
    const row = items[ii];
    setTargetScope('today');
    setTargetSnap(!past && block && session && row && row.id ? Training.targetSnapshot(block, session.id, row.id, session.week || 1) : null);
    setTargetFor(ii);
  }
  const [swapping, setSwapping] = useState(null);
  const [swapScope, setSwapScope] = useState(null);   // a swap that could apply to the rest of the block
  const [menuOpen, setMenuOpen] = useState(null);  // index of the exercise whose options are open
  const [unitsFor, setUnitsFor] = useState(null);   // index of the movement whose machine units are open
  const [setupFor, setSetupFor] = useState(null);   // index of the movement whose setup note is open
  const [help, setHelp] = useState(null);          // which "?" explainer is open
  const [pastFor, setPastFor] = useState(null);    // exercise id whose history sheet is open
  const [noteOpen, setNoteOpen] = useState(null);  // exercise id whose note field is open
  const [formOpen, setFormOpen] = useState(null);  // exercise id whose form notes are showing
  const [setMenu, setSetMenu] = useState(null);    // "ii:si" of the set whose type/remove menu is open
  const [justDone, setJustDone] = useState(null);  // "ii:si" of the tick that was just pressed, for the pop
  const [lift, setLift] = useState({ ii: -1, n: 0 });  // bumped on each tick, so the buddy does the rep too
  const [pr, setPr] = useState(null);              // a record just set, showing its celebration
  const [plateFor, setPlateFor] = useState(null);  // "exerciseIndex:setIndex" whose plate breakdown is open
  // The rest clock. Held in component state because it ticks, and mirrored into the store because
  // the player gets unmounted by things that are none of its business - a tab switch, a reload, an
  // update landing - and a countdown you cannot see is not a countdown. Only picked back up if it
  // belongs to THIS session and has not already run out.
  const [rest, setRestState] = useState(() => {
    const saved = t.restRun;
    if (!saved || saved.logId !== logId || !(saved.endsAt > Date.now())) return null;
    return { endsAt: saved.endsAt, seconds: saved.seconds, from: saved.from || null, goIi: saved.goIi == null ? null : saved.goIi, alerted: false };
  });
  function setRest(next) {
    setRestState(prev => {
      const val = typeof next === 'function' ? next(prev) : next;
      // Only when the clock itself changes. `alerted` flips on the second it runs out and is no
      // business of the store's.
      if ((prev && prev.endsAt) !== (val && val.endsAt)) {
        trainUpdate(update, (tr) => {
          // `goIi` rides along: it is what makes the next-up line a button, and a rest that
          // survived a reload came back with a dead line instead of a live one.
          if (val) tr.restRun = { endsAt: val.endsAt, seconds: val.seconds, from: val.from || null, goIi: val.goIi == null ? null : val.goIi, logId: logId };
          else delete tr.restRun;
        });
      }
      return val;
    });
  }
  const [tick, setTick] = useState(0);
  const [notes, setNotes] = useState(existing ? existing.notes || '' : '');
  const [exNotes, setExNotes] = useState(() => (existing && existing.exerciseNotes) || {});
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [sessionMenu, setSessionMenu] = useState(false);  // the header's MORE, for the whole session
  const [notesOpen, setNotesOpen] = useState(false);        // the session notes field, off the header
  const [targetFor, setTargetFor] = useState(null); // index of the movement whose prescription is open
  const [signOff, setSignOff] = useState(null);    // the buddy's send-off, once the session is saved
  const [startedAt] = useState(() => (existing && existing.startedAt ? Date.parse(existing.startedAt) : Date.now()));
  // Anything in today's plan that the gym you are standing in has not got. Computed once, on open,
  // because it is a question about the room you walked into rather than about the plan.
  const [unavailable, setUnavailable] = useState(() => (existing ? [] : missingHere(items, gym, t.custom)));
  // How the night went, from the sleep and recovery the app already syncs. Only offered on a fresh
  // session: coming back to one you started half an hour ago and being asked about your sleep would
  // be daft.
  const [readiness] = useState(() => {
    if (existing || !session) return null;
    try { const r = readinessFor(db, today); return isFinite(r) ? Math.round(r) : null; } catch (_) { return null; }
  });
  const [adjust, setAdjust] = useState(() => {
    if (existing || !session) return null;
    try {
      const r = readinessFor(db, today);
      if (!isFinite(r)) return null;
      const a = Training.readinessAdjust(session, Math.round(r), { custom: t.custom });
      return a.action === 'none' ? null : a;
    } catch (_) { return null; }
  });
  useBackClose(onExit);

  useEffect(() => {
    if (!onFocusMode) return;
    onFocusMode(true);
    return () => onFocusMode(false);
  }, []);
  useEffect(() => { const h = setInterval(() => setTick(x => x + 1), 1000); return () => clearInterval(h); }, []);

  const restLeft = rest ? Math.max(0, Math.ceil((rest.endsAt - Date.now()) / 1000)) : 0;
  // The app bar's buddy walks the lane as the rest timer (BarBuddy's pacer); it reads this, and the
  // clock stays here.
  useEffect(() => {
    setBarRest(rest ? { endsAt: rest.endsAt, seconds: rest.seconds } : null);
    return () => setBarRest(null);
  }, [rest && rest.endsAt, rest && rest.seconds]);
  // Fire once, on the tick the timer runs out. `rest.alerted` is the latch: without it every
  // re-render during the zero second would buzz again.
  useEffect(() => {
    if (!rest || restLeft > 0 || rest.alerted) return;
    setRest(r => (r ? Object.assign({}, r, { alerted: true }) : r));
    restAlert(t.prefs);
    const h = setTimeout(() => setRest(null), 2500);
    return () => clearTimeout(h);
  }, [restLeft, rest]);

  function persist(nextItems, nextNotes, nextExNotes) {
    const flat = [];
    (nextItems || items).forEach(it => {
      it.sets.forEach((s, i) => {
        flat.push(Object.assign({
          // itemId says WHICH line of the plan this set belongs to, which exerciseId cannot when a
          // day programmes the same movement twice. Everything downstream still reads exerciseId, so
          // this is additive: history, tonnage and PRs are untouched.
          exerciseId: it.exerciseId, itemId: it.id || null, setIndex: i, type: s.type || 'work',
          // What makes this set THIS set when two devices have both added one at the same position.
          id: s.id || undefined,
          weightKg: +s.weightKg || 0, reps: s.reps == null ? null : +s.reps,
          rir: s.rir == null ? null : +s.rir, done: !!s.done,
        }, s.optional ? { optional: true } : null, specOf(it.exerciseId).unit === 'pin' ? { unit: 'pin' } : null, +s.bwKg > 0 ? { bwKg: +s.bwKg } : null));
      });
    });
    // One prescription per MOVEMENT, not per set: a handful of small objects against a session,
    // against the hundreds of set rows it already writes. It is what lets a movement added or swapped
    // mid-session still know what it was asked for when you come back to it, and it covers a freeform
    // session, which has no plan behind it to read from at all.
    const itemTargets = {};
    (nextItems || items).forEach(it => { if (it.id && it.target) itemTargets[it.id] = it.target; });
    trainUpdate(update, (tr) => {
      const i = tr.logs.findIndex(l => l.id === logId);
      const row = {
        id: logId, dateISO: dateISO,
        blockId: blockId || (existing && existing.blockId) || null,
        sessionId: sessionId || (existing && existing.sessionId) || null,
        name: (session && session.name) || (existing && existing.name) || 'Empty session',
        startedAt: (i >= 0 && tr.logs[i].startedAt) || new Date(startedAt).toISOString(),
        notes: nextNotes == null ? notes : nextNotes,
        exerciseNotes: nextExNotes || exNotes,
        itemTargets: itemTargets,
        sets: flat,
      };
      if (i >= 0) tr.logs[i] = Object.assign({}, tr.logs[i], row); else tr.logs.push(row);
    });
  }
  function mutate(fn) {
    setItems(prev => {
      // Every row is rebuilt from scratch here on every edit, so anything not named is lost on the
      // first tap - which is why `id` is spelled out: it is what ties a logged set back to its line
      // in the plan. Everything the PLAN says about a line has to survive the same way. It did not,
      // so ticking a single set quietly took away that line's intensity technique, its coaching
      // note, the substitutions its author wrote against it, and any record of what it was before
      // somebody replaced it. None of that is a property of the sets, and none of it should have
      // depended on whether you had touched them yet.
      const next = prev.map(it => ({
        _k: it._k, id: it.id || null, exerciseId: it.exerciseId, target: it.target, note: it.note,
        superset: it.superset, sets: it.sets.map(s => Object.assign({ id: 's' + trainUid() }, s)),
        alts: it.alts || null, choice: it.choice || null, technique: it.technique || null,
        planNote: it.planNote || null, warmups: it.warmups == null ? null : it.warmups,
        swap: it.swap || null,
        baseExerciseId: it.baseExerciseId || null, basePlanNote: it.basePlanNote || null,
      }));
      fn(next);
      withKeys(next);
      persist(next);
      return next;
    });
  }
  /* Is the movement you are ON still on screen?

     Scrolling down to see what is coming is the most common thing anyone does mid-session, and it
     used to cost you the set you were in the middle of: you looked, then scrolled back hunting for
     the card, because nothing pinned said which one it was. A sticky card header would answer it,
     and would also cost 46px on top of the 140px the brand bar and the session bar already hold -
     nearly a quarter of the screen given over to chrome on a phone.

     So nothing new is pinned. The bar that is ALREADY pinned changes what it says: while the open
     card is in view it names the session, and once the card is gone it names the movement instead
     and offers the way back. The spine underneath does not change, so the session-level anchor is
     never lost, and neither reading is ever on screen at the same time as the thing it duplicates.

     The margin is the pinned chrome. Without it the card counts as visible while it sits behind the
     two bars, which is the one position where you can see least and most need telling. */
  useEffect(() => {
    const el = openRowsRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setOpenOffScreen(false); return; }
    let io = null;
    /* The margin is the pinned chrome, MEASURED. It was hardcoded at 146 - the brand bar plus the
       session bar on a phone - and neither number is fixed: `--appbar-h` is zeroed above 1024px
       where the brand bar is not drawn, and the session bar grows when a title wraps or the
       "Editing" line appears. One constant was wrong in both directions: on a desktop window it
       discounted 69px of plainly visible page and flipped the bar while the set table was still on
       screen; on an edited past session it stayed quiet after the rows had gone. */
    const arm = () => {
      if (io) io.disconnect();
      const appbar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--appbar-h')) || 0;
      const bar = barRef.current ? barRef.current.getBoundingClientRect().height : 77;
      io = new IntersectionObserver(
        es => setOpenOffScreen(!es[es.length - 1].isIntersecting),
        { rootMargin: '-' + Math.round(appbar + bar) + 'px 0px 0px 0px', threshold: 0 },
      );
      io.observe(el);
    };
    arm();
    // Crossing the desktop breakpoint in a resized window, or an orientation change, changes the
    // chrome without changing anything this effect depends on.
    window.addEventListener('resize', arm);
    return () => { window.removeEventListener('resize', arm); if (io) io.disconnect(); };
  }, [focus, items.length, past]);
  // Back to the set you are on. Also used when you tap what is next from the rest bar, so "take me
  // there" is one behaviour with one implementation rather than two that drift.
  function scrollToOpen() {
    const el = openCardRef.current;
    if (!el || !el.scrollIntoView) return;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { el.scrollIntoView(); }
  }
  function goTo(ii) {
    setFocus(ii);
    setPlateFor(null);
    setMenuOpen(null);
    // After the focus change has been painted, or there is nothing at the new position to scroll to.
    setTimeout(scrollToOpen, 60);
  }

  /* A back-off set is 15% under the top set you ACTUALLY lifted, not under the one the plan guessed.
     It used to be fixed when the session opened, so typing 45 into set one left set two at 35 - 22%
     under, beside a note promising 15. Re-derived whenever a top-set weight changes; a back-off row
     you have typed into yourself is yours and stops being re-derived. */
  function syncBackOff(row) {
    const work = row.sets.filter(isWorkRow);
    const top = Math.max(0, ...work.filter(x => !x.backOff).map(x => +x.weightKg || 0));
    if (!(top > 0)) return;
    const w = Training.backOffLoad(top, Training.byId(row.exerciseId, t.custom), specOf(row.exerciseId));
    work.forEach(x => { if (x.backOff && !x.done && w > 0) x.weightKg = w; });
  }
  function setField(ii, si, key, value) {
    mutate(n => {
      const row = n[ii].sets[si];
      row[key] = value;
      if (key === 'weightKg') {
        if (row.backOff) row.backOff = false;
        else syncBackOff(n[ii]);
      }
    });
    // Typing a weight by hand is the moment the warm-up hint has done its job, so it retires itself
    // rather than repeating on all eight movements of every session forever. A hint that outstays
    // the thing it is teaching stops reading as help and starts reading as chrome. The rule itself
    // is written up in "How your plan is built", which is where it lives permanently.
    if (key === 'weightKg' && +value > 0 && !t.prefs.sawWarmupHint) {
      trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { sawWarmupHint: true }); });
    }
  }
  const setupOf = (exId) => Training.setupFor(exId, { gym: gym, custom: t.custom, prefs: t.prefs });
  // A note about how this machine is set up for you, kept with the machine at this gym.
  function saveSetup(ii, text) {
    const exId = items[ii].exerciseId;
    const clean = String(text || '').trim().slice(0, 120);
    trainUpdate(update, (tr) => {
      const g = gym && (tr.gyms || []).filter(x => x.id === gym.id)[0];
      if (g) {
        g.machines = g.machines || {};
        g.machines[exId] = Object.assign({}, g.machines[exId], { setup: clean });
        if (!clean) delete g.machines[exId].setup;
        return;
      }
      const c = (tr.custom || []).filter(x => x.id === exId)[0];
      if (c) { if (clean) c.setup = clean; else delete c.setup; return; }
      const m = Object.assign({}, tr.prefs.machineSetup);
      if (clean) m[exId] = clean; else delete m[exId];
      tr.prefs = Object.assign({}, tr.prefs, { machineSetup: m });
    });
    showToast && showToast(clean ? 'Setup saved.' : 'Setup cleared.');
  }
  // Change what this movement's machine shows. The numbers already typed keep reading the same on
  // screen, so the stored weight is re-expressed rather than left to jump; the choice is remembered
  // for THIS machine at THIS gym (or for the movement, with no gym), so it is asked once.
  function saveSpec(ii, next) {
    const exId = items[ii].exerciseId;
    const old = specOf(exId);
    const spec = Object.assign({}, next, { explicit: true });
    specNow.current[exId] = spec;
    mutate(n => {
      n[ii].sets.forEach(s => {
        if (+s.weightKg > 0) s.weightKg = Training.fromMachine(Training.toMachine(s.weightKg, old), spec);
      });
    });
    const keep = { unit: spec.unit, step: spec.step, perSide: !!spec.perSide };
    trainUpdate(update, (tr) => {
      const g = gym && (tr.gyms || []).filter(x => x.id === gym.id)[0];
      if (g) {
        g.machines = g.machines || {};
        g.machines[exId] = Object.assign({}, g.machines[exId], { load: keep });
        return;
      }
      const c = (tr.custom || []).filter(x => x.id === exId)[0];
      if (c) { c.load = keep; return; }
      tr.prefs = Object.assign({}, tr.prefs, { machineLoads: Object.assign({}, tr.prefs.machineLoads, { [exId]: keep }) });
    });
    showToast && showToast('Saved. ' + Training.specLabel(spec) + '.');
  }
  function cycleType(ii, si) {
    mutate(n => {
      const cur = n[ii].sets[si].type || 'work';
      const i = SET_TYPES.findIndex(x => x.v === cur);
      n[ii].sets[si].type = SET_TYPES[(i + 1) % SET_TYPES.length].v;
    });
  }

  function toggleDone(ii, si) {
    const row = items[ii].sets[si];
    const wasDone = row.done;
    // Work out what the set WILL be before mutating, not after. `mutate` goes through a setState
    // updater, which React runs when it schedules the re-render rather than inline, so anything read
    // back straight afterwards is the old value. That is why the record check silently never fired.
    const tgt = items[ii].target;
    const filled = {
      // The carry-over above is part of what the set WILL be, so the record check has to see it too.
      // Read from the row alone and a personal best logged by a bare tick went uncelebrated.
      weightKg: (+row.weightKg || 0) || (row.lastTime && +row.lastTime.weightKg > 0 && !wasDone ? +row.lastTime.weightKg : 0),
      reps: (row.reps == null || row.reps === '')
        ? (tgt && Training.repAim(tgt) != null ? Training.repAim(tgt) : (row.lastTime ? row.lastTime.reps : null))
        : +row.reps,
    };
    // You are part of the load on a bodyweight movement, and your weight on the day is written onto
    // the set so it can never be rewritten by a later weigh-in.
    const bwKg = isBodyweightLift(items[ii].exerciseId, t.custom) ? bodyWeightOn(db, dateISO) : 0;
    mutate(n => {
      const s = n[ii].sets[si];
      s.done = !s.done;
      if (s.done && bwKg > 0) s.bwKg = bwKg;
      if (s.done && (s.reps == null || s.reps === '')) s.reps = filled.reps;
      // And the weight, but ONLY from a real last time, and only into the box where you can see it.
      //
      // This is a change of mind, so it is worth saying what changed. The rule was that ticking must
      // never write a weight, because a weight the app invented is a weight you did not lift. That
      // is still true of an invented one. But the box opens EMPTY under the effort-not-load rule, so
      // a tick with nothing typed was logging a set of no weight at all: no tonnage, no e1RM, no
      // record check, a hole in the history that the progression then reads. The set was silently
      // worse than not logged.
      //
      // What is written here is not a prescription and never appears before you act. Nothing is
      // suggested up front, the headline still talks in reps and effort, and this lands only once
      // you have said the set happened - at which point "the same as last time" is the single most
      // likely truth, and it is written into the field in plain sight where one tap corrects it.
      // With no last time there is nothing honest to write, so it stays empty.
      if (s.done && !(+s.weightKg > 0) && s.lastTime && +s.lastTime.weightKg > 0) s.weightKg = +s.lastTime.weightKg;
      if (!s.done) delete s.pr;
      if (s.done && !s.backOff) syncBackOff(n[ii]);
    });
    if (wasDone) return;   // un-ticking should never start a rest, or claim a record

    // The buzz is the point. Phone on the bench, chalky hands, eyes anywhere but the screen: a short
    // vibration confirms the tap without you having to look back down and check.
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (_) {}
    setJustDone(ii + ':' + si);
    setTimeout(() => setJustDone(j => (j === ii + ':' + si ? null : j)), 220);
    // Your buddy does the rep with you. Driven off the tick rather than a timer, so it moves when
    // you move and stays still when you do.
    setLift(l => ({ ii, n: (l.ii === ii ? l.n : 0) + 1 }));

    // A record, worked out against everything before today plus the earlier sets of this session.
    // Warm-ups and drop sets are excluded, so a light back-off set cannot claim one.
    const setType = items[ii].sets[si].type || 'work';
    if (setType === 'work' && filled && filled.reps > 0 && (filled.weightKg > 0 || bwKg > 0)) {
      const best = Training.bestBefore(t.logs, items[ii].exerciseId, dateISO, logId);
      // Folded in with the same rule the history of records uses, so the two cannot disagree.
      Training.foldSessionSets(best, items[ii].sets.filter((prev, pi) => pi < si && prev.done && (prev.type || 'work') === 'work'));
      const hit = Training.prKind(filled.weightKg, filled.reps, best, bwKg);
      if (hit) {
        try { if (navigator.vibrate) navigator.vibrate([30, 50, 30, 50, 90]); } catch (_) {}
        prFanfare(t.prefs);
        setPr({ exerciseId: items[ii].exerciseId, weightKg: filled.weightKg, bwKg: bwKg, reps: filled.reps, kind: hit.kind, label: hit.label });
        // And kept on the row, so the record is still there when the flash has gone and you look back
        // down the card - the moment the flash covers is the one moment you were not looking.
        mutate(n => { if (n[ii] && n[ii].sets[si]) n[ii].sets[si].pr = hit.label || 'Best yet'; });
      }
    }

    const it = items[ii];
    const type = it.sets[si].type || 'work';
    const nextType = it.sets[si + 1] && it.sets[si + 1].type;
    // A drop set is defined by NOT resting into it, and the same goes for the next leg of a
    // superset. Starting a countdown there would be telling the user to do the opposite of the
    // technique they just chose.
    const skipRest = type === 'drop' || nextType === 'drop' || (it.superset && items.some(x => x !== it && x.superset === it.superset));
    if (t.prefs.restTimer && !skipRest) {
      const secs = restFor(it.target);
      // What the rest is FOR. A bare countdown tells you when to move but not what to move to, and
      // the answer is not si + 1: rows get ticked in any order, so the next set is the first one
      // still unlogged. When there is none left, the movement is done and saying so is the point.
      const workRows = it.sets.map((s, i) => ({ s: s, i: i })).filter(x => x.i === si || isWorkRow(x.s));
      const nextPos = workRows.findIndex(x => x.i !== si && !x.s.done);
      // Where it is, as well as what it is called: the line naming your next set is the one thing on
      // this bar you might want to ACT on, and it was text.
      const nextMovement = nextUnfinished(items, ii);
      setRest({
        endsAt: Date.now() + secs * 1000, seconds: secs, alerted: false,
        // When this movement is finished, the next one by name: "Next movement is ready" made you
        // tap through to find out what it was.
        from: nextPos < 0
          ? (nextMovement >= 0 ? codes[nextMovement] + ' · ' + ((Training.byId(items[nextMovement].exerciseId, t.custom) || {}).name || 'next movement') : null)
          : codes[ii] + ' · set ' + (nextPos + 1) + ' of ' + workRows.length,
        goIi: nextPos < 0 ? (nextMovement >= 0 ? nextMovement : null) : ii,
      });
    }
    // Finishing an exercise moves you on, because otherwise you are looking at a card of ticks.
    // Same rule as nextUnfinished: an unticked warm-up is not outstanding work, and treating it as
    // such meant the advance never fired at all on those movements.
    const allDone = it.sets.every((s, i) => (i === si ? true : s.done || !isWorkRow(s)));
    if (allDone) {
      // A distinct double-buzz for finishing a movement, against the single tap for a set. Two
      // different events should never feel like the same event through a pocket, and this is the one
      // that means "that is the last of those, the card is about to change under you".
      try { if (navigator.vibrate) navigator.vibrate([14, 60, 22]); } catch (_) {}
    }
    if (allDone && ii === focus) {
      // The next thing with work left in it, which is not the same as the next one along. Sessions
      // get done out of order - a rack is busy, so you take the accessory first - and advancing
      // blindly to ii + 1 landed you on a card of ticks you had already filled, with the actual next
      // movement further down and nothing saying so.
      const nextUp = nextUnfinished(items, ii);
      // Scrolled to, not just switched to. The next movement with work left can be ABOVE the one you
      // just finished - out-of-order sessions are the reason this wraps - and moving focus there
      // reflows the three bands by hundreds of pixels while you are looking at the bottom of the
      // screen. Landing on it is the difference between the page helping and the page lurching.
      if (nextUp >= 0) setTimeout(() => { setFocus(f => (f === ii ? nextUp : f)); setTimeout(scrollToOpen, 80); }, 450);
    }
  }
  function addSet(ii) {
    mutate(n => {
      const list = n[ii].sets;
      const last = list.filter(s => (s.type || 'work') === 'work').slice(-1)[0] || list[list.length - 1];
      // A copy of the last set in everything but who it is: sharing its id would make the merge think
      // the two were one set.
      list.push(Object.assign({}, last || { type: 'work' }, { id: 's' + trainUid(), done: false, reps: null, type: 'work', setIndex: list.length }));
    });
  }
  function removeSet(ii, si) { mutate(n => { n[ii].sets.splice(si, 1); }); }
  function addWarmups(ii) {
    mutate(n => {
      const it = n[ii];
      const work = it.sets.filter(s => (s.type || 'work') === 'work')[0];
      const ups = Training.warmupSets((work && work.weightKg) || 0, Training.byId(it.exerciseId, t.custom), { count: it.warmups });
      const rows = ups.map((u, i) => ({ setIndex: i, exerciseId: it.exerciseId, type: 'warmup', weightKg: u.weightKg, reps: null, targetReps: String(u.reps), rir: null, done: false, lastTime: null }));
      it.sets = rows.concat(it.sets.filter(s => (s.type || 'work') !== 'warmup'));
    });
  }
  function addExercise(exId) {
    setPicking(false);
    mutate(n => {
      const fresh = Training.newItemFor(exId, { style: block && block.style, week: (session && session.week) || 1, custom: t.custom });
      const pre = Training.prefillSets({ exerciseId: exId, target: fresh.target }, t.logs, t.custom, preFor(exId));
      // Added mid-session, so it has no line in the plan to point back to. It gets its own id so
      // its sets still group as one movement when the session is reopened.
      n.push({ id: 'add_' + trainUid(), exerciseId: exId, target: fresh.target, sets: pre.sets, note: coachNote(pre), superset: null });
    });
    setFocus(items.length);
  }
  function removeExercise(ii) {
    mutate(n => { n.splice(ii, 1); });
    setFocus(f => Math.max(0, Math.min(f, items.length - 2)));
  }
  /* One movement becoming another, as a row. Every route that replaces something mid-session builds
     the new row through here, because the row is REBUILT rather than edited - fresh prefilled sets,
     a fresh coach note - and each rebuild used to quietly drop the three fields that make a
     replacement reversible: the author's substitution list, the open slot it belongs to, and which
     movement the plan originally asked for. Losing those meant the picker you had just used could
     not offer you the way back. */
  function replacedRow(old, exId) {
    const pre = Training.prefillSets({ exerciseId: exId, target: old.target || { sets: (old.sets || []).length, repLow: 8, repHigh: 12 } }, t.logs, t.custom, preFor(exId));
    const row = {
      _k: old._k, id: old.id || ('swap_' + trainUid()), exerciseId: old.exerciseId, target: old.target,
      sets: pre.sets, note: coachNote(pre), superset: old.superset,
      alts: old.alts || null, choice: old.choice || null, slot: old.slot || null,
      // The technique and the warm-ups belong to the SLOT rather than to whatever is filling it: a
      // block built to finish this line with a drop set still finishes it with a drop set when the
      // machine is busy and you are on the dumbbells instead.
      technique: old.technique || null, warmups: old.warmups == null ? null : old.warmups,
      baseExerciseId: old.baseExerciseId, planNote: old.planNote, basePlanNote: old.basePlanNote,
      sourceName: old.sourceName || null,
    };
    // Training owns what a replacement MEANS - what the way back is, and which note stops being
    // true - exactly as it does for a replacement made on the plan rather than in the gym.
    Training.replaceExercise(row, exId);
    return row;
  }
  /* Answering an "or" line mid-session. Today's row is rebuilt the way any replacement is - fresh
     sets prefilled from THAT movement's history - and the block takes the answer from this week on,
     on every day that shares the question (Training.applyChoiceFrom). No "just today or the rest?"
     sheet: the toggle is on the line every session, so changing your mind is one tap, not a setting.
     Editing a past session from History changes that log only - the plan has moved on. */
  function pickChoice(ii, exId) {
    const row = items[ii];
    if (!row || !row.choice || row.exerciseId === exId) return;
    if ((row.sets || []).some(x => x.done)) return;
    mutate(n => { n[ii] = replacedRow(n[ii], exId); });
    if (past || !block || !session) return;
    trainUpdate(update, (tr) => {
      const i = tr.blocks.findIndex(b => b.id === block.id);
      if (i >= 0) Training.applyChoiceFrom(tr.blocks[i], row.choice.key, exId, session.week || 1);
    });
  }
  /* Changing what fills a slot mid-programme. Same rule as an "or" line: today's row is rebuilt from
     that movement's own history, and the programme takes the answer from this week on (weeks already
     trained keep what was lifted). It is the person's own answer, never "instead of" anything. */
  function pickSlot(ii, exId, remember) {
    const row = items[ii];
    if (!row || !row.slot || (row.exerciseId === exId && row.slot.answered)) return;
    if ((row.sets || []).some(x => x.done)) return;
    const answered = { key: row.slot.key, answered: true, by: 'you' };
    mutate(n => { n[ii] = Object.assign(replacedRow(n[ii], exId), { baseExerciseId: null, basePlanNote: null, alts: null, slot: answered }); });
    trainUpdate(update, (tr) => {
      if (remember) tr.prefs = Object.assign({}, tr.prefs, { kit: Object.assign({}, tr.prefs.kit, { [row.slot.key]: exId }) });
      if (past || !block || !session) return;
      const i = tr.blocks.findIndex(b => b.id === block.id);
      if (i >= 0) Training.fillSlot(tr.blocks[i], row.slot.key, exId, { fromWeek: session.week || 1 });
    });
  }
  function swapExercise(ii, exId) {
    const wasId = items[ii] && items[ii].exerciseId;
    mutate(n => { n[ii] = replacedRow(n[ii], exId); });
    // Today is changed. Whether the BLOCK should change is a different question, and only the person
    // knows the answer: a machine being busy is today, a grip that suits you better is the rest of
    // the block. Asked only when there is something to ask about, which is when the movement we just
    // replaced actually appears in sessions still to come.
    // The line, not the movement: a day can programme the same lift twice (a heavy set and a
    // back-off) and a split can write the same day twice a week, and changing your grip on one of
    // them is not a decision about the others.
    if (!block || !session || !wasId || wasId === exId) return;
    const itemId = items[ii] && items[ii].id;
    const reach = itemId ? Training.slotReach(block, session.id, itemId, session.week) : 0;
    const offer = gymOffer(gym, wasId, exId, t.custom);
    if (reach > 1 || offer) setSwapScope({ from: wasId, planId: items[ii].baseExerciseId || wasId, to: exId, week: session.week, reach: reach, itemId: itemId, offer: offer });
  }
  /* Which machine this line is done on at this gym (Training.rememberStation). Kept on the gym, so
     it is asked once: by line, and for the movement in every other plan too unless this programme
     uses the movement for two different lines. Today's row is rebuilt on the answer's own history,
     unless a set is already in - then today stands and the answer starts next time. */
  const [stationFor, setStationFor] = useState(null);
  function pickStation(ii, useId) {
    const row = items[ii];
    if (!row) return;
    const plan = Training.planMovement(row);
    const own = useId && useId !== plan ? useId : null;
    let said = null;
    trainUpdate(update, (tr) => { said = Training.rememberStation(tr, block, row, own, { todayISO: dateISO }); });
    const started = (row.sets || []).some(x => x.done);
    if (!started && own !== (row.gymMapped ? row.exerciseId : null)) {
      mutate(n => {
        const back = row.gymMapped ? replacedRow(n[ii], plan) : n[ii];
        const next = own ? replacedRow(back, own) : back;
        n[ii] = Object.assign(next, { sourceName: row.sourceName || null, gymMapped: !!own, station: own ? 'line' : null });
        if (!own) { n[ii].baseExerciseId = null; n[ii].basePlanNote = null; }
      });
    }
    setStationFor(null);
    const ex = own ? Training.byId(own, t.custom) : null;
    const where = (said && said.gym && said.gym.name) || 'your gym';
    if (showToast) showToast((own ? (ex ? ex.name : 'That') + ' is your ' + Training.lineTitle(block, row, t.custom) + ' at ' + where + '.'
      : 'As written, at ' + where + '.') + (said && said.created ? ' Saved as a gym you can rename in Settings.' : '') + (started ? ' From your next session.' : ''));
  }
  // A line nobody answered this session is passed over once; twice and it stops asking.
  function noteStationSkips(tr) {
    const keys = items.filter(it => (it.sets || []).some(x => x.done) && Training.stationAsks(block, it, gym, t.custom, t.prefs.stationSkips))
      .map(it => Training.stationSkipKey(gym, block, it));
    if (!keys.length) return;
    const sk = Object.assign({}, tr.prefs.stationSkips);
    keys.forEach(k => { sk[k] = (sk[k] || 0) + 1; });
    tr.prefs = Object.assign({}, tr.prefs, { stationSkips: sk });
  }
  /* ---- reordering ----
     Everything that changes the order goes through applyOrder, given the new order as a list of row
     keys. Focus and any open sheet are INDICES, so they are re-pointed at the row they were on rather
     than the slot it used to occupy: moving a movement you are not doing must not move you off the
     one you are. A pair pulled apart stops being a pair, because the A1 / A2 codes are a promise
     about order. */
  function applyOrder(keys) {
    const openKey = items[focus] && items[focus]._k;
    const menuKey = typeof menuOpen === 'number' && items[menuOpen] ? items[menuOpen]._k : null;
    mutate(n => {
      const by = {};
      n.forEach(x => { by[x._k] = x; });
      n.splice(0, n.length, ...keys.map(k => by[k]).filter(Boolean));
      Training.dropBrokenGroups(n, 'superset');
    });
    if (openKey != null && keys.indexOf(openKey) >= 0) setFocus(keys.indexOf(openKey));
    if (menuKey != null && keys.indexOf(menuKey) >= 0) setMenuOpen(keys.indexOf(menuKey));
  }
  // A row's order after moving the row (and its superset partner) so it starts at `to`.
  function orderAfter(list, key, to) {
    const rows = list.map(x => ({ id: x._k, superset: x.superset }));
    return Training.reorderUnits(rows, key, to, 'superset').map(r => r.id);
  }
  // The fine adjustment, from the movement's menu: one step, a row at a time.
  function move(ii, delta) {
    const to = ii + delta;
    if (to < 0 || to >= items.length) return;
    const keys = items.map(x => x._k);
    keys.splice(to, 0, keys.splice(ii, 1)[0]);
    applyOrder(keys);
  }
  // Which movements can be dragged: the ones still to do, minus the one that is open.
  const queueKeys = items.filter((it, ii) => {
    if (ii === focus) return false;
    const work = it.sets.filter(isWorkRow);
    return !(work.length > 0 && work.every(s => s.done));
  }).map(it => it._k);
  // A drop inside "Up next" reorders the queue only: the queued movements swap among the slots the
  // queue already occupies, so everything finished, and the movement open, stays exactly where it is.
  function dropQueued(key, toQ) {
    const rows = queueKeys.map(k => ({ id: k, superset: (items.filter(x => x._k === k)[0] || {}).superset }));
    const nextQ = Training.reorderUnits(rows, key, toQ, 'superset').map(r => r.id);
    const out = items.map(x => x._k);
    let j = 0;
    out.forEach((k, i) => { if (queueKeys.indexOf(k) >= 0) out[i] = nextQ[j++]; });
    applyOrder(out);
  }
  const dnd = useDragList({
    ids: queueKeys,
    onDrop: dropQueued,
    unitOf: (k) => (items.filter(x => x._k === k)[0] || {}).superset || null,
    // Every sheet below is holding an index into this list, and a reorder underneath one would point
    // it at the wrong movement.
    disabled: menuOpen != null || swapping != null || targetFor != null || plateFor != null || setupFor != null
      || unitsFor != null || pastFor != null || setMenu != null || picking || sessionMenu || notesOpen || confirmEnd || !!help || !!pr || !!signOff,
  });
  // "The rack is taken, do this one now": the commonest reorder mid-session. The movement (with its
  // superset partner) goes straight after the one you are on and becomes the one you are on. What you
  // leave keeps its sets, and the app still comes back to it when everything else is done.
  function doNow(ii) {
    const key = items[ii] && items[ii]._k;
    if (key == null) return;
    const g = items[ii].superset;
    let lo = ii, hi = ii;
    while (g && lo > 0 && items[lo - 1].superset === g) lo--;
    while (g && hi < items.length - 1 && items[hi + 1].superset === g) hi++;
    const rest = items.filter((x, i) => i < lo || i > hi).map(x => x._k);
    const open = focus >= 0 && items[focus] && (focus < lo || focus > hi) ? rest.indexOf(items[focus]._k) : -1;
    // With nothing open, it goes in front of the first thing still to do.
    const at = open >= 0 ? open + 1 : Math.max(0, rest.findIndex(k => queueKeys.indexOf(k) >= 0));
    const next = orderAfter(items, items[lo]._k, at);
    applyOrder(next);
    goTo(next.indexOf(key));
  }
  // Pair with the next movement. Supersets are almost always adjacent, so "make a superset" needing
  // a multi-select picker would be ceremony for nothing.
  function toggleSuperset(ii) {
    mutate(n => {
      if (n[ii].superset) {
        const g = n[ii].superset;
        n.forEach(x => { if (x.superset === g) x.superset = null; });
      } else if (n[ii + 1]) {
        const g = 'ss' + Date.now().toString(36);
        n[ii].superset = g; n[ii + 1].superset = g;
      }
    });
  }
  function setExNote(id, v) {
    const next = Object.assign({}, exNotes, { [id]: v });
    setExNotes(next);
    persist(null, null, next);
  }

  // Everything the sign-off needs about the session that has just ended, gathered BEFORE the write
  // so it reads the same list the screen was showing. Facts only; Game.sessionPraise decides which
  // of them is worth leading with.
  function signOffFacts() {
    const work = it => it.sets.filter(s => s.done && (s.type || 'work') !== 'warmup');
    const doneSets = items.reduce((a, it) => a + work(it).length, 0);
    const log = { id: logId, dateISO: dateISO, sets: items.reduce((a, it) => a.concat(it.sets.filter(s => s.done).map(s => Object.assign({}, s, { exerciseId: it.exerciseId }))), []) };
    // Previous sessions only: prsInLog already excludes this log by id, and the averages must not be
    // dragged toward the session they are being compared against.
    const prior = t.logs.filter(l => l.id !== logId);
    const prs = doneSets ? Training.prsInLog(prior, log) : [];
    const priorTon = prior.map(l => Training.tonnage(l)).filter(v => v > 0);
    // Where today sits in the block's week, counting this session, so "that is the week done" can
    // only fire on the session that actually closed it.
    let weekDone = 0, weekOf = 0, finishedBlock = false;
    if (block) {
      const prog = Training.blockProgress(block, dateISO);
      const wk = Training.weekSessions(block, prog.week);
      const loggedIds = {};
      prior.forEach(l => { if (l.sessionId) loggedIds[l.sessionId] = 1; });
      if (sessionId) loggedIds[sessionId] = 1;
      weekOf = wk.length;
      weekDone = wk.filter(s => loggedIds[s.id]).length;
      finishedBlock = (block.sessions || []).every(s => loggedIds[s.id]);
    }
    return {
      sets: doneSets,
      prs: prs.length,
      first: prior.length === 0,
      minutes: Math.max(1, Math.round((Date.now() - startedAt) / 60000)),
      tonnageKg: Training.tonnage(log),
      avgTonnageKg: priorTon.length >= 3 ? priorTon.slice(-8).reduce((a, b) => a + b, 0) / Math.min(8, priorTon.length) : 0,
      weekDone, weekOf, blockFinished: finishedBlock,
      sessionsLast7: prior.filter(l => daysBetween(l.dateISO, dateISO) < 7).length + 1,
      name: (session && session.name) || 'Session',
      blockName: block ? block.name : null,
      // The receipt. The send-off used to be praise and three numbers, which is a lovely moment and
      // no record of what just happened: you closed it and the only way to see what you had actually
      // lifted was to go and find the session in History.
      movementsDone: items.filter(it => it.sets.some(s => s.done && (s.type || 'work') !== 'warmup')).length,
      movementsTotal: items.length,
      prList: prs.slice(0, 3).map(p => ({
        name: (Training.byId(p.exerciseId, t.custom) || {}).name || p.exerciseId,
        label: p.label,
      })),
      movements: items.map((it, ii) => {
        const logged = it.sets.filter(s => s.done && (s.type || 'work') !== 'warmup');
        return {
          name: codes[ii] + ' · ' + ((Training.byId(it.exerciseId, t.custom) || {}).name || it.exerciseId),
          detail: logged.length
            ? setsSummary(logged, kg => machineStr(kg, specOf(it.exerciseId), units))
            : 'not logged',
          logged: logged.length > 0,
        };
      }),
    };
  }

  function finish() {
    const facts = signOffFacts();
    trainUpdate(update, (tr, d) => {
      if (!past && block) noteStationSkips(tr);
      // The session is over, so the countdown into its next set is too.
      if (tr.restRun && tr.restRun.logId === logId) delete tr.restRun;
      /* And so is the pointer that says you are in one. It used to be dropped by `closeSession`,
         which runs when the send-off is dismissed - so a phone put down on the buddy's screen, or an
         app the OS reloaded before it was tapped away, kept a pointer at a session that had already
         ended and opened the Train tab back into it on every launch. The pointer is cleared with the
         same write that stamps `endedAt`, because that write is what actually ends the session. */
      delete tr.open;
      const i = tr.logs.findIndex(l => l.id === logId);
      if (i >= 0) {
        tr.logs[i].endedAt = new Date().toISOString();
        // The sets you did not tick used to be deleted here, which made an accidental Finish - or a
        // set you simply forgot to tick - unrecoverable: the rows were gone, and with them what the
        // session had actually asked for. They stay, unticked. Nothing counts them: every reader of
        // a log, in the engine and on the screens alike, filters on `done`, and now that a finished
        // session can be reopened from History, an untidy row is a set you can go back and tick.
        //
        // Nothing ticked at all is still nothing to keep. Tombstoned, not just spliced: the sync
        // unions training logs by id, so a row merely removed from this copy is handed straight back
        // by the other one and the session returns looking like one you had started.
        if (!(tr.logs[i].sets || []).some(s => s.done)) { tr.logs.splice(i, 1); tombstone(d, [logId]); }
      }
    });
    // An empty session leaves as quietly as it arrived. A real one gets its moment: the buddy, the
    // numbers, and a line about what actually happened, rather than a toast sliding past the button
    // you have just pressed.
    if (!facts.sets) { showToast && showToast('Nothing logged, so nothing saved.'); onFinish(); return; }
    // Correcting a session from last Tuesday is not a session ending, and the buddy congratulating
    // you on a workout you finished a week ago would be nonsense. It saves and gets out of the way.
    if (past) { showToast && showToast('Session updated.'); onFinish(); return; }
    setSignOff(facts);
  }

  const totalSets = items.reduce((a, it) => a + it.sets.filter(isWorkRow).length, 0);
  const doneSets = items.reduce((a, it) => a + it.sets.filter(s => s.done && (s.type || 'work') !== 'warmup').length, 0);
  /* The session as its MOVEMENTS: one cell each, in the order they will be done.
   *
   * Each cell fills left to right with its own sets, so the set you are on is still visible inside
   * the movement you are on - eight cells that each know how far through they are, rather than
   * sixteen that know nothing about which lift they belong to. Warm-ups are left out here exactly as
   * they are left out of both counts. */
  const spine = items.map(it => {
    const w = it.sets.filter(isWorkRow);
    const d = w.filter(s => s.done).length;
    return { total: w.length, done: d, complete: w.length > 0 && d === w.length, frac: w.length ? d / w.length : 0 };
  }).filter(x => x.total > 0);
  // The movement you are ON: the one open in front of you if it still has work in it, and otherwise
  // the first one not finished. When everything is done there is no movement to be on.
  const spineAt = (() => {
    const first = spine.findIndex(x => !x.complete);
    if (first < 0) return -1;
    return (spine[focus] && !spine[focus].complete) ? focus : first;
  })();
  const doneMovements = spine.filter(x => x.complete).length;
  const elapsed = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const allWorkDone = totalSets > 0 && doneSets === totalSets;
  const codes = Training.sessionCodes(items);
  /* Roughly how much session is left, by the same arithmetic that told you "about 76 min" when you
     picked the day: sets still to do, times their own rest plus the forty seconds the set takes.
     Counted from what is LEFT rather than from the clock, so stopping to talk to somebody does not
     make it claim you are behind - the app has no way of knowing you were resting, and a tracker
     that tells you off for chatting is a tracker people stop opening.

     Deliberately a fact and not a pace judgement. "Running long" is a number plus an opinion about
     how you should be spending your evening, and this app does not hold opinions about that. */
  const minsLeft = Math.round(items.reduce((a, it) => {
    const left = it.sets.filter(sx => !sx.done && isWorkRow(sx)).length;
    return a + left * ((restFor(it.target) + 40) / 60);
  }, 0));
  // The movement you are on, for the bar to name once its card has scrolled away.
  const focusIt = items[focus];
  const focusEx = focusIt && (focusIt.slot && !focusIt.slot.answered && Training.slotOf(focusIt.slot.key)
    ? { name: Training.slotOf(focusIt.slot.key).name }
    : { name: Training.lineTitle(block, focusIt, t.custom) });
  const focusWork = focusIt ? focusIt.sets.filter(isWorkRow) : [];
  const focusNext = focusWork.findIndex(sx => !sx.done);

  return (
    // Finish rides at the end of the list now, so the only thing to clear is the rest bar, and only
    // while it is up. Nothing is pinned over the session otherwise.
    <div className="fade-in" style={{ paddingBottom: rest ? '112px' : '24px' }}>
      {/* ---- SESSION BAR, per `Session.dc.html` ----
          A live session is the one screen in the app that owns the phone for an hour, and the design
          gives it its own chrome to say so: the header's purple, the session's name, and the whole
          session's progress drawn across the full width underneath with the count that matters
          hanging off its end. On the paper background this was a back link, a title and a hairline,
          which read as a page heading rather than as an instrument you are mid-way through.

          It sits directly under the brand bar, which no longer steps aside for a session, so it is one
          purple block with one rule under it, rather than two purple blocks with the page showing
          between them. Its `top-0` needs no safe-area inset for the same reason the brand header
          never did: `theme-color` paints the status bar and the web view begins below it.

          `-mt-6` cancels the page wrapper's `pt-6` exactly as `-mx-5` already cancels its `px-5`.
          That 24px of paper is the gutter that used to sit BETWEEN the two purple bars; with the
          brand bar gone it was left stranded above this one, a cream strip along the top edge of the
          screen at scroll 0. It is not visible once you scroll, which is precisely why a bar that is
          only ever seen mid-scroll can carry a fault like this for months. */}
      <div ref={barRef} className="sticky z-20 -mx-5 -mt-6 mb-6 border-b-[3px]"
        style={{ top: 'var(--appbar-h)', background: 'var(--header)', borderColor: 'var(--border)' }}>
        <div className="flex items-center gap-2 px-3 pt-2 pb-2">
          {/* The way back NAMES where it goes, like every other back control in the app
              (`SubScreen`, app.jsx) - and unlike the bare chevron this replaces, which was the only
              unlabelled navigation left in the module. It matters more here than anywhere: the brand
              bar and the tab bar both step aside for a session, so this is the only navigation on
              the screen. It no longer ends anything either - see `onExit` below. */}
          <button onClick={onExit} aria-label="Back to Train"
            className="pf text-[11px] uppercase hit shrink-0 flex items-center gap-1"
            style={{ color: 'var(--nav-off)', letterSpacing: '0.1em' }}>
            <Icon.chevron width="12" height="12" style={{ transform: 'rotate(180deg)' }} />Train
          </button>
          {/* Your buddy is in the room with you for the whole hour, not only on the movement you have
              open. It is the same idle strip the header uses everywhere else, so it costs no new art. */}
          <SessionBuddy db={db} pattern={items[focus] && (Training.byId(items[focus].exerciseId, t.custom) || {}).pattern} trigger={lift.n} />
          {/* Two lines, because one could not hold it. The name, the week and the count were a single
              9.5px pixel string competing with a back link, a sprite and a MORE button for 375px, and
              the pixel face is about twice the width of the body face at the same size: "Lower B ·
              Week 2" alone spent three quarters of what was left, and on a longer day name it
              truncated to nothing. Splitting on the natural break makes the title BIGGER rather than
              smaller, and gives the count somewhere to live that is not the end of the spine.

              What each line answers is different, which is why they separate cleanly: line one is
              WHICH session, line two is WHERE you are in it. */}
          <div className="flex-1 min-w-0 leading-tight">
            {/* Two readings of the same bar, one at a time. While the open card is on screen this
                names the SESSION, which is what a header is for. Once the card has scrolled out from
                under the chrome it names the MOVEMENT and becomes the way back to it, because at
                that moment "which session is this" is a question nobody has and "where was I" is the
                only question anybody has. Nothing new is pinned to do it. */}
            {openOffScreen && focusEx ? (
              <button onClick={scrollToOpen} className="w-full text-left" aria-label={'Back to ' + focusEx.name}>
                <span className="block pf text-[11px] uppercase truncate" style={{ color: 'var(--header-text)', letterSpacing: '0.08em' }}>
                  {codes[focus]} {focusEx.name}
                </span>
                <span className="block pf text-[11px] uppercase truncate mt-[3px]" style={{ color: 'var(--on-header-accent)', letterSpacing: '0.1em' }}>
                  {focusNext < 0 ? 'All sets in' : 'Set ' + (focusNext + 1) + ' of ' + focusWork.length} · Tap to go back
                </span>
              </button>
            ) : (
              <>
                <div className="pf text-[11px] uppercase truncate" style={{ color: 'var(--header-text)', letterSpacing: '0.08em' }}>
                  {(session && session.name) || (existing && existing.name) || 'Empty session'}
                </div>
                <div className="pf text-[11px] uppercase truncate mt-[3px]" style={{ color: 'var(--nav-off)', letterSpacing: '0.1em' }}>
                  {session && session.week ? 'Week ' + session.week + ' · ' : ''}{doneMovements} of {spine.length} done
                </div>
              </>
            )}
            {/* The running clock used to sit here in gold, directly above a spine that reports the
                same session better. After five hours it is measuring how long the phone has been
                unlocked, not how the session is going, and it was the more prominent of the two
                numbers. It moved to the More sheet, which is where you go for a fact ABOUT the
                session rather than for the next set.

                What stays is the one thing the title cannot say for itself - that you are correcting
                a past session rather than running one - and that is a fixed short string, not a
                number that ticks, which is the only thing the pixel face should be asked to set. */}
            {past && <div className="pf text-[11px] uppercase mt-1" style={{ color: 'var(--on-header-accent)', letterSpacing: '0.11em' }}>
              Editing · {relativeDay(dateISO, today).toLowerCase()}
            </div>}
          </div>
          <button onClick={() => setSessionMenu(true)} aria-label="Session options"
            className="pf text-[11px] uppercase shrink-0 px-2.5"
            style={{ minHeight: 38, background: 'var(--cardhead-bg)', border: '2px solid var(--border)', color: 'var(--header-text)', letterSpacing: '0.1em' }}>More</button>
        </div>
        {/* ---- the spine ----
            One cell per MOVEMENT, evenly spaced, in the order you will do them: green once it is
            finished, gold for the one you are on, empty ahead. Each cell fills left to right with
            its own sets, so where you are inside the movement is in the same picture without the
            bar having to be sixteen anonymous cells.

            It used to group cells by movement AND paint the whole current movement gold, which put
            two gold cells above the words "0 / 16 sets" on a session where nothing had been logged
            at all - the bar reading started and the count reading not started, on the same line.
            Gold means one thing now, the movement in front of you, and the count beside it counts
            the same things the cells do.

            Deliberately not tappable: the movement headers are the navigation, and two ways to jump
            around was the confusion this screen already had.

            It sits on the header's own purple with no rule above it, because it is the second LINE
            of one bar and not a second bar. It used to open `--card` behind a 3px border, which is
            what turned one header into two stacked ones. The cells carry their own 2px frames, so
            they still read against the purple.

            It spans the full width now. The "3 / 8 done" count used to sit on its right, which cost
            the bar a fixed 70px at exactly the moment it could least afford it: an eight-movement
            leg day divided what was left into cells about 30px wide, and the one you are ON has to
            be findable at a glance from arm's length. The count says the same thing as the cells, so
            it is not lost by moving up into the title, where it also answers the question the title
            line above it raises. */}
        <div className="px-3 pb-2.5">
          <div className="flex gap-[4px]" aria-hidden="true">
            {spine.map((cell, i) => {
              // What is left of the cell once its finished sets are filled in: gold on the movement
              // you are on, nothing on one you have not reached.
              const rest = i === spineAt ? 'var(--accent)' : 'var(--track)';
              const pct = Math.round(cell.frac * 100);
              return (
                <i key={i} className="flex-1 min-w-0" style={{
                  height: 10, border: '2px solid var(--border)', transition: 'background .18s',
                  background: cell.complete ? 'var(--good)'
                    : pct > 0 ? 'linear-gradient(to right, var(--good) 0 ' + pct + '%, ' + rest + ' ' + pct + '% 100%)'
                      : rest,
                }} />
              );
            })}
          </div>
        </div>
      </div>

      {/* Train the day you are actually having. The autoregulation literature is consistent that
          adjusting to how recovered someone is beats running the written plan into the ground, and
          that the useful adjustment is a small one. Almost nobody can do this because it needs to
          know how you slept, and we already sync that for the buddy.
          Always an offer: someone who slept badly and wants to train anyway is allowed to. */}
      {/* Both of these are offers, not the session: a Banner (DESIGN.md) - one --sunk strip, a line
          of text and two text actions - rather than a framed card with a gold button that outranked
          the work below it. The set table is the screen's job; these sit above it and get out of
          the way in one tap. */}
      {adjust && (
        <SessionBanner
          text={<><span style={{ fontWeight: 600 }}>Readiness {readiness}.</span> {adjust.text}</>}
          yes={adjust.action === 'trim' ? 'Trim it' : 'Ease off'}
          no="Run as written"
          onNo={() => setAdjust(null)}
          onYes={() => {
            mutate(n => {
              (adjust.drop || []).slice().sort((a, b) => b.index - a.index).forEach(d => { n.splice(d.index, 1); });
              if (adjust.rirDelta) n.forEach(it => { if (it.target) it.target = Object.assign({}, it.target, { rir: Math.min(5, (it.target.rir || 2) + adjust.rirDelta) }); });
            });
            showToast && showToast(adjust.action === 'trim' ? 'Trimmed for today.' : 'Eased off for today.');
            setAdjust(null);
          }} />
      )}

      {/* The rack is taken, or you are at the hotel gym. Offer the fix rather than making someone
          swap five movements by hand before they can start. */}
      {unavailable.length > 0 && (
        <SessionBanner
          text={<><span style={{ fontWeight: 600 }}>Not at {gym ? gym.name : 'this gym'}:</span>{' '}
            {unavailable.map(u => (Training.byId(u.exerciseId, t.custom) || {}).name).filter(Boolean).join(', ')}.</>}
          yes="Swap them" no="Leave them"
          onNo={() => setUnavailable([])}
          onYes={() => {
            mutate(n => {
              unavailable.forEach(u => {
                if (!u.alt) return;
                const old2 = n[u.index];
                if (!old2) return;
                n[u.index] = replacedRow(old2, u.alt);
              });
            });
            showToast && showToast('Swapped for what is here.');
            setUnavailable([]);
          }} />
      )}

      {session && session.deload && (
        <div className="text-[11px] mb-4 px-3 py-2" style={{ background: 'color-mix(in srgb, var(--warn) 14%, var(--surface2))', color: 'var(--warn)' }}>
          Deload week. Keep the weight honest, halve the work, leave plenty in the tank.
        </div>
      )}

      {items.length === 0 && (
        <Card className="p-4 mb-4 mt-2">
          <div className="text-[13px] mb-1">Nothing in this session yet.</div>
          <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>Add the first movement. Next time it comes back with your weights already in.</div>
        </Card>
      )}

      {/* ---- the session, as an accordion ----
          Every movement stays on screen as a header, so the shape of the session is always visible
          and jumping to any of it is one tap. Only the one you are working on is open. The letter
          codes down the left are how a coach writes a programme: A1 and A2 are done back to back,
          A then B then C is the order. It tells you where you are without a word of explanation. */}
      {/* renderRow is a named function rather than an inline map callback for exactly one reason: the
          movements still to come are drawn as rows inside a shared "Up next" card rather than as
          their own boxes, and the row body - the open and closed headers, the whole working table,
          every handler - has to be identical either way. `grouped` changes nothing but the wrapper. */}
      {(() => { function renderRow(it, ii, grouped, drag) {
        const ex = Training.byId(it.exerciseId, t.custom);
        const tgt = it.target;
        const open = ii === focus;
        const work = it.sets.filter(isWorkRow);
        const done = work.length > 0 && work.every(s => s.done);
        const warmups = it.sets.filter(s => (s.type || 'work') === 'warmup');
        const hist = Training.exerciseHistory(t.logs, it.exerciseId);
        // The set you are about to do: its tick is the gold one, and it gets the steppers.
        const activeSi = open ? it.sets.findIndex(x => isWorkRow(x) && !x.done) : -1;
        return (
          <div key={it._k || it.exerciseId + '_' + ii}
            ref={drag ? drag.ref : (open ? openCardRef : null)}
            data-drag-id={drag ? drag['data-drag-id'] : undefined}
            onPointerDown={drag ? drag.onPointerDown : undefined}
            className={grouped ? '' : 'pixel-box mb-4'}
            style={Object.assign(
              grouped ? { borderTop: '2px solid var(--border)' } : { background: 'var(--card)' },
              drag ? drag.style : null,
              // `scrollIntoView` aligns to the top of the SCROLLPORT, which is underneath 140px of
              // pinned bars, so without this the card is returned to with its header behind the
              // chrome. The browser owns this offset; doing it by hand means measuring the bars.
              open ? { scrollMarginTop: 'calc(var(--appbar-h) + 90px)' } : null,
            )}>
            {/* ---- header, always visible ----
                The movement you are ON gets the design's filled ink title bar, the same object every
                panel in this design opens with. The others stay as light rows. That one difference
                is what says "this is the exercise you are doing"; before, six identical cream cards
                said it with nothing but a chevron rotation. */}
            <div className="flex items-stretch">
            <button onClick={() => { if (drag && dnd.justDropped()) return; setFocus(open ? -1 : ii); setPlateFor(null); setMenuOpen(false); }}
              className={'flex-1 min-w-0 flex items-center gap-2.5 text-left ' + (open ? 'px-2.5 py-2' : 'p-3')}
              style={open ? { background: 'var(--cardhead-bg)', borderBottom: '2px solid var(--border)' } : null}>
              <span className="pf text-[11px] shrink-0 flex items-center justify-center"
                style={open
                  ? { color: 'var(--accent)' }
                  : { width: 30, height: 30, border: '2px solid var(--border)', background: done ? 'var(--good)' : 'var(--card)', color: done ? '#fff' : 'var(--accent-ink)' }}>{codes[ii]}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold leading-tight" style={{ color: open ? 'var(--cardhead-text)' : done ? 'var(--muted)' : 'var(--text)' }}>
                  {it.slot && !it.slot.answered && Training.slotOf(it.slot.key) ? Training.slotOf(it.slot.key).name : Training.lineTitle(block, it, t.custom)}
                  {/* A line Macrosaurus added to somebody else's programme says so, so it is never
                      mistaken for the author's. */}
                  {it.id && session && (session.exercises || []).some(x => x.id === it.id && x.addedBy) && (
                    <span className="ml-2 text-[11px]" style={{ color: 'var(--muted2)', fontWeight: 600 }}>added</span>
                  )}
                </span>
                {/* The subtitle answers a different question in each of the three states, which is
                    what makes the closed rows worth reading at all. Open: which set you are on.
                    Finished: what you actually put in, so a scan down the card stack is a receipt.
                    Ahead of you: what you are being asked for. It used to say the prescription in
                    every state, so a movement you had already done still read as work outstanding. */}
                <span className="block pf text-[11px] uppercase mt-1.5" style={{
                  color: open ? 'var(--nav-off)' : done ? 'var(--good-ink)' : 'var(--accent-ink)', letterSpacing: '0.1em',
                }}>
                  {open
                    ? (work.every(s => s.done)
                      // Open and finished: "Set 2 of 2" reads as one still to do, on a card whose
                      // every row is already green.
                      ? 'All ' + work.length + ' sets logged'
                      : 'Set ' + ((work.findIndex(s => !s.done) + 1) || work.length) + ' of ' + work.length)
                    : done
                      ? work.length + ' x ' + (work[0] && work[0].weightKg > 0 ? wStr(work[0].weightKg, it.exerciseId) : 'BW') + ' logged'
                      // Started and stepped away from: how far you got, so it reads as unfinished
                      // business rather than a fresh prescription you have not touched.
                      : work.some(s => s.done)
                        ? work.filter(s => s.done).length + ' of ' + work.length + ' sets logged · ' + (work.length - work.filter(s => s.done).length) + ' to go'
                      : Training.setsLabel({ sets: work.length, setsOptional: it.sets.filter(x => x.optional && !x.done).length }) + ' x ' + (tgt ? Training.repLabel(tgt) : '–') + (tgt ? (style.toFailure ? (tgt.rir > 0 ? ' · last set to failure' : ' to failure') : ' at ' + tgt.rir + ' RIR') : ' reps')}
                </span>
              </span>
              {open
                ? <span className="shrink-0" style={{ color: 'var(--cardhead-text)' }}><Icon.chevron width="16" height="16" style={{ transform: 'rotate(90deg)' }} /></span>
                : done
                  ? <span className="shrink-0 w-6 h-6 flex items-center justify-center" style={{ background: 'var(--good)', color: '#fff' }}><Tick size={12} /></span>
                  : <span className="shrink-0" style={{ color: 'var(--muted2)' }}><Icon.chevron width="16" height="16" /></span>}
            </button>
            {/* The way to pick a queued movement up. Only rows still to do can move: a finished one is a
                receipt and the open one is where you are standing. Holding anywhere on the row works
                too, this is the target for the person who did not know that. */}
            {drag && <DragHandle dnd={dnd} id={it._k} label={ex ? ex.name : 'this movement'} onTap={() => setMenuOpen(ii)} />}
            </div>

            {open && (
              <div className="px-3 pb-3 pt-3">
                {/* ---- the prescription, with the jargon explained where it appears.
                     The design sets the cues as framed chips on the left and what you owe as plain
                     text on the right, so the whole prescription is one line instead of three. ---- */}
                <div className="flex items-center gap-2 mb-4">
                  {tgt && (style.toFailure
                    ? <MetaBit label={(tgt.rirLast == null ? tgt.rir : tgt.rirLast) > 0 ? 'Intro week' : (tgt.rir > 0 ? 'Last set to failure' : 'To failure')}
                      onHelp={() => setHelp('failure')} hideHelp={t.prefs.hideHelp} />
                    : <MetaBit label={tgt.rir + ' RIR'} onHelp={() => setHelp('rir')} hideHelp={t.prefs.hideHelp} />)}
                  {tgt && tgt.tempo && <MetaBit label={tgt.tempo} onHelp={() => setHelp('tempo:' + tgt.tempo)} hideHelp={t.prefs.hideHelp} />}
                  {tgt && <MetaBit label={fmtRest(restFor(tgt))} onHelp={() => setHelp('rest')} muted hideHelp={t.prefs.hideHelp} />}
                  {/* The buddy used to stand at the end of this row, where three cues plus the
                      prescription plus a 36px sprite did not fit a 375px card and it hung over the
                      border. It lives in the header now, where it is on screen for the whole session
                      instead of only for whichever movement happens to be open. */}
                  {/* The prescription is also the way to change it: one tap from the card rather than
                      two menus deep. */}
                  <button type="button" onClick={() => tgt && openTarget(ii)} disabled={!tgt}
                    aria-label={'Change sets and reps, now ' + work.length + ' sets of ' + (tgt ? Training.repLabel(tgt).replace('-', ' to ') : '') + ' reps'}
                    className="ml-auto shrink-0 text-[12px] text-right" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
                    {/* repLabel, so a fixed target reads "10 reps" and not "10–10 reps". */}
                    {work.length} {work.length === 1 ? 'set' : 'sets'} · {tgt ? Training.repLabel(tgt).replace('-', '–') : '–'} reps
                  </button>
                </div>

                {/* A slot: the job the plan named and the kit you picked for it, with the way to
                    change it. Locked once a set is ticked, like an "or" line. */}
                {/* Not picked yet: the plan named a job, so the first time it comes up the card asks
                    which kit, one tap, before there is anything to log. Whatever is picked here is
                    set for the rest of the programme, like a pick made on Your kit. */}
                {it.slot && !it.slot.answered && Training.slotOf(it.slot.key) && (() => {
                  const sl = Training.slotOf(it.slot.key);
                  const eq = gym ? Training.gymEquipment(gym).equipment : null;
                  const opts = sl.options.filter(o => Training.byId(o.id, t.custom));
                  return (
                    <div className="mb-3 p-3" style={{ background: 'var(--sunk)' }}>
                      <div className="text-[15px] mb-1" style={{ fontWeight: 700 }}>What are you using?</div>
                      <div className="text-[13px] mb-3 leading-snug" style={{ color: 'var(--muted)' }}>
                        The plan says {sl.name.toLowerCase()}. Pick the kit and it stays for the rest of {(block && block.name) || 'the programme'}.
                      </div>
                      <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }} role="group" aria-label={'Kit for ' + sl.name}>
                        {opts.map(o => {
                          const ex2 = Training.byId(o.id, t.custom);
                          const away = eq && ex2 && eq.indexOf(ex2.equipment) === -1;
                          return (
                            <button key={o.id} type="button" onClick={() => pickSlot(ii, o.id, true)}
                              className="pixel-box text-left px-2.5 py-2" style={{ minHeight: 56, background: 'var(--card)', opacity: away ? 0.55 : 1 }}>
                              <span className="block text-[15px]" style={{ fontWeight: 600 }}>{o.kit}</span>
                              <span className="block text-[12px] truncate" style={{ color: 'var(--muted)' }}>{away ? 'Not at ' + gym.name : ex2.name}</span>
                            </button>
                          );
                        })}
                      </div>
                      <button type="button" onClick={() => setSlotFor(ii)} className="text-[13px] mt-1" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
                        Something else
                      </button>
                    </div>
                  );
                })()}
                {it.slot && it.slot.answered && Training.slotOf(it.slot.key) && (() => {
                  const locked = (it.sets || []).some(x => x.done);
                  return (
                    <div className="flex items-center gap-2 mb-2 text-[13px]" style={{ minHeight: 32 }}>
                      <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--muted)' }}>
                        {Training.slotOf(it.slot.key).name} · <span style={{ color: 'var(--text2)', fontWeight: 600 }}>{Training.slotKit(it.slot.key, it.exerciseId, t.custom)}</span>
                      </span>
                      {!locked && (
                        <button onClick={() => setSlotFor(ii)} className="shrink-0 px-1" aria-label={'Change the kit for ' + Training.slotOf(it.slot.key).name}
                          style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>Change</button>
                      )}
                    </div>
                  );
                })()}
                {/* Which machine, the first time this line comes up at this gym. Only for kit that
                    differs gym to gym (Training.stationAsks), never blocking: log without answering
                    and it asks again next time, twice at most. */}
                {!past && block && Training.stationAsks(block, it, gym, t.custom, t.prefs.stationSkips) && (
                  <div className="mb-3 p-3" style={{ background: 'var(--sunk)' }}>
                    <div className="text-[15px] mb-1" style={{ fontWeight: 700 }}>Which machine here?</div>
                    <div className="text-[13px] mb-2 leading-snug" style={{ color: 'var(--muted)' }}>
                      Pick the exact one you use{gym ? ' at ' + gym.name : ''}, so every session's numbers are on the same machine. Asked once.
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setStationFor(ii)} className="pixel-box px-3 text-[14px]"
                        style={{ minHeight: 44, background: 'var(--card)', fontWeight: 700 }}>Pick my machine</button>
                      <button type="button" onClick={() => pickStation(ii, null)} className="px-2 text-[13px]"
                        style={{ minHeight: 44, color: 'var(--link)', fontWeight: 600 }}>No particular one</button>
                    </div>
                  </div>
                )}
                {it.gymMapped && (() => {
                  const st = Training.byId(it.exerciseId, t.custom);
                  const title = Training.lineTitle(block, it, t.custom);
                  if (!st || st.name === title) return null;
                  const locked = (it.sets || []).some(x => x.done);
                  return (
                    <div className="flex items-center gap-2 mb-2 text-[13px]" style={{ minHeight: 32 }}>
                      <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--muted)' }}>
                        {gym ? 'At ' + gym.name : 'Your machine'} · <span style={{ color: 'var(--text2)', fontWeight: 600 }}>{st.name}</span>
                      </span>
                      {!locked && (
                        <button onClick={() => setStationFor(ii)} className="shrink-0 px-1" aria-label={'Change the machine for ' + title}
                          style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>Change</button>
                      )}
                    </div>
                  );
                })()}
                {/* An "or" line: the author's options, answered here. Locked once a set is ticked,
                    because by then what you lifted has answered it. */}
                {it.choice && !it.slot && (
                  <div className="mb-2">
                    <ChoiceToggle item={it} custom={t.custom} onPick={(id) => pickChoice(ii, id)}
                      locked={(it.sets || []).some(x => x.done)} />
                  </div>
                )}

                {/* The note is advice for BEFORE you lift. Once a set is in, "only 6 last time, ten
                    percent off" is about a session that is over, so it gives way to one line on how
                    today is going against last time. A stall note stays: it is asking for a decision. */}
                {it.note && !it.swap && work.some(x => x.done) && (() => {
                  const line = soFarLine(work, kg => wStr(kg, it.exerciseId));
                  return line ? (
                    <div className="text-[12px] mb-2 leading-snug" style={{ color: line.ahead ? 'var(--good-ink)' : 'var(--muted)', fontWeight: 600 }}>{line.text}</div>
                  ) : null;
                })()}
                {it.note && (it.swap || !work.some(x => x.done)) && (
                  <div className="text-[12px] mb-2 leading-snug" style={{ color: 'var(--accent-ink)' }}>
                    {it.note}
                    {/* A stall is the one note that asks for a decision rather than reporting one,
                        and it was asking for it with no way to say yes: you read "change the
                        movement" and then went hunting for the swap tool yourself. The button is
                        the note's own verb. */}
                    {it.swap && (
                      <button onClick={() => setSwapping(ii)}
                        className="pixel-box px-2.5 ml-2 text-[11px] align-middle"
                        style={{ minHeight: 34, background: 'var(--surface2)', color: 'var(--text2)' }}>
                        Change it
                      </button>
                    )}
                  </div>
                )}

                {/* What the plan's author wrote against this movement, and what they asked for on its
                    last set. Both come out of an imported programme and both are instructions, not
                    decoration: "1 second pause at the bottom" and "two drop sets at 25%" are the
                    difference between doing the exercise and doing their exercise. */}
                {it.technique && (
                  <div className="text-[12px] mb-2 px-2.5 py-2 leading-snug"
                    style={{ background: 'color-mix(in srgb, var(--warn) 14%, var(--surface2))', color: 'var(--text2)' }}>
                    <b>On the last set:</b> {it.technique}
                  </div>
                )}
                {/* Your own machine setup stays in view until the first set: it is short, it is
                    yours, and it is what you need while adjusting the seat. */}
                {!(it.slot && !it.slot.answered) && !work.some(x => x.done) && setupOf(it.exerciseId) && (
                  <div className="text-[13px] mb-2 leading-snug" style={{ color: 'var(--text2)' }}>
                    <span style={{ color: 'var(--muted2)' }}>Setup: </span>{setupOf(it.exerciseId)}
                  </div>
                )}
                {/* The author's form note, folded behind one line. Worth reading once and then known;
                    open, it pushed the set table - the part of the card you actually touch - half a
                    screen down on every movement. */}
                {it.planNote && (
                  <div className="mb-2">
                    <button onClick={() => setFormOpen(formOpen === it.exerciseId ? null : it.exerciseId)}
                      aria-expanded={formOpen === it.exerciseId}
                      className="text-[13px] flex items-center gap-1.5" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
                      <span aria-hidden="true" className="inline-flex items-center justify-center text-[11px]"
                        style={{ width: 18, height: 18, border: '2px solid currentColor', borderRadius: 999, fontWeight: 700 }}>i</span>
                      {formOpen === it.exerciseId ? 'Hide how to do it' : 'How to do it'}
                    </button>
                    {formOpen === it.exerciseId && (
                      <div className="text-[13px] leading-snug mt-1 px-3 py-2.5" style={{ background: 'var(--sunk)', color: 'var(--text2)' }}>
                        {it.planNote}
                      </div>
                    )}
                  </div>
                )}

                {/* ---- what you did last time, ABOVE the table ----
                    It used to sit under the set rows, which is the one place it is no use: you type
                    into the first row, and the thing you are trying to beat was below the fold. And
                    it showed a single set, so "30kg x 9, 30kg x 9, 27.5kg x 8", the shape of the
                    session and the drop-off on the last one and the whole reason to look, came back as
                    "30kg x 9". Still only a reference line and never a number in the box: we ask for
                    an effort, and what that costs in kilos is the lifter's call on the day. */}
                {/* How the machine is set up for you, until you have started: it is what you need while
                    you are adjusting the seat and no use once you are under the weight. */}
                {(() => {
                  // Each row now carries its own "last time" under it, where you are actually
                  // looking when you type, so the summary line above the table would only repeat it.
                  if (it.sets.some(x => x.lastTime)) return null;
                  // A grip you have never done has no history, so the line borrows the movement it
                  // came from and says whose number it is. Deliberately only the LINE: the weight box
                  // stays empty, because a wide-grip row is not the weight of a plain one and a
                  // number sitting in an input reads as an instruction rather than a reference.
                  const ref = Training.lastReference(t.logs, it.exerciseId, today, t.custom);
                  if (!ref || !ref.borrowed) return null;
                  const from = Training.byId(ref.fromId, t.custom);
                  return (
                    <div className="text-[12px] mb-2 leading-snug" style={{ color: 'var(--muted)' }}>
                      New to this one. On {from ? from.name : 'the plain version'} you did {wStr(ref.best.weightKg, it.exerciseId)} × {ref.best.repsAtBest}
                    </div>
                  );
                })()}

                {/* Say that the warm-up exists, to the only people who cannot see it.
                    The ramp below is worked out FROM the weight in set one, and set one opens empty,
                    so on a fresh movement the feature was invisible: a line that only appears once
                    you have done the thing that makes it appear teaches nobody it is there. This is
                    the offer, and it is careful to be an offer - the app is not asking what you
                    should lift or telling you what to, it is saying that if you happen to have a
                    number in mind it will do the arithmetic around it. Shown only where a ramp would
                    actually follow, so it never promises something it will not deliver. */}
                {/* Probed at the weight this movement is ACTUALLY likely to carry, not a flat 60kg.
                    `warmupSets` short-circuits on the real number - isolation under 15kg gets nothing
                    at all - so the flat probe promised a ramp to somebody whose lateral raise is 10kg
                    and then produced none, which is the one thing an offer must not do. */}
                {!(it.slot && !it.slot.answered) && !t.prefs.sawWarmupHint && warmups.length === 0 && !work.some(x => x.done) && work[0] && !(work[0].weightKg > 0)
                  && Training.warmupSets((work[0].lastTime && work[0].lastTime.weightKg) || 60, ex, { count: it.warmups }).length > 0 && (
                  <div className="text-[12px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
                    Got a weight in mind? Put it in set 1 and a warm-up is worked out for it.
                  </div>
                )}

                {/* Warm-up, only until you have started. Once the first working set is in, telling
                    you what to warm up with is stale advice taking up a third of the card. */}
                {!(it.slot && !it.slot.answered) && warmups.length === 0 && !work.some(x => x.done) && work[0] && work[0].weightKg > 0
                  && Training.warmupSets(work[0].weightKg, ex, { count: it.warmups }).length > 0 && (
                  <div className="text-[12px] mb-4 leading-snug" style={{ color: 'var(--accent-ink)' }}>
                    <span style={{ color: 'var(--muted2)' }}>Warm up: </span>
                    {/* A suggestion and nothing more: no rows, no ticks, nothing logged. Where the
                        plan states a count it decides how many rungs are on this line, and says
                        nothing about it - a warm-up that announces itself is a warm-up being treated
                        as a step you owe somebody. */}
                    {Training.warmupSets(work[0].weightKg, ex, { count: it.warmups }).map(u => u.reps + ' @ ' + toDisplayWeight(u.weightKg, units) + unitLabel(units)).join(', ')}
                  </div>
                )}

                {/* One shot. This is the whole psychological mechanism the style runs on: somebody
                    who knows a movement gets three or four cracks treats the first two as rehearsal,
                    and somebody who knows there is one set does not. It is said on the movement you
                    are about to do, once, and only while it is still ahead of you - a line telling
                    you to lock in, above a set you have already finished, is noise. */}
                {/* ONE line of coaching above the table: the progression note when there is one
                    (it is about THIS lift, today), and this when there is not. */}
                {!(it.slot && !it.slot.answered) && style.toFailure && !it.note && !work.some(x => x.done) && tgt && (
                  <div className="text-[12px] mb-3 px-2.5 py-2 leading-snug"
                    style={{ borderLeft: '3px solid var(--accent)', background: 'var(--surface2)', color: 'var(--text2)' }}>
                    {(tgt.rirLast == null ? tgt.rir : tgt.rirLast) > 0
                      ? 'Intro week. Leave ' + (tgt.rirLast == null ? tgt.rir : tgt.rirLast) + ' in the tank on the last set: this week is what earns you the next five.'
                      : work.length === 1
                        ? 'One set here. Make it count: take it to the rep where the weight stops moving.'
                        : tgt.rir > 0
                          ? setWords(work.length) + '. Stop ' + (work.length === 2 ? 'the first one' : 'the early ones') + ' a rep short; the last is the one you take until the weight stops moving.'
                          : setWords(work.length) + ', ' + (work.length === 2 ? 'both' : 'all') + ' to failure. ' + (work.length === 2 ? 'The second is' : 'The later ones are') + ' lighter for exactly that reason.'}
                  </div>
                )}

                {/* ---- set table ----
                    The ref the session bar watches is on the ROWS, not on the card around them.
                    A card is mostly not the set you are on: its last hundred pixels are a note field
                    and three tools, and while those are on screen the card counts as visible even
                    though every row you could log into has gone. Watching the rows asks the question
                    the bar actually answers, which is "can I still reach my next set from here". */}
                <div ref={open ? openRowsRef : null} style={it.slot && !it.slot.answered ? { display: 'none' } : null}>
                <div className="flex items-center gap-2 pb-2">
                  <div className="w-8 pf text-[11px] uppercase" style={{ color: 'var(--muted2)' }}>Set</div>
                  <div className="flex-1 pf text-[11px] uppercase text-center" style={{ color: 'var(--muted2)' }}>{(isBodyweightLift(it.exerciseId, t.custom) ? '+' : '') + machineSuffix(specOf(it.exerciseId), units).trim()}</div>
                  <div className="flex-1 pf text-[11px] uppercase text-center" style={{ color: 'var(--muted2)' }}>Reps</div>
                  {!style.toFailure && <div className="w-11 pf text-[11px] uppercase text-center" style={{ color: 'var(--muted2)' }}>RIR</div>}
                  <div className="w-12 pf text-[11px] uppercase text-center" style={{ color: 'var(--muted2)' }}>Done</div>
                </div>

                {it.sets.map((s, si) => {
                  const type = s.type || 'work';
                  const tone = SET_TYPE_TONE[type];
                  const workIndex = it.sets.slice(0, si + 1).filter(x => (x.type || 'work') !== 'warmup').length;
                  const cellStyle = { background: 'var(--surface2)', color: s.done ? 'var(--text)' : 'var(--muted)' };
                  // 15px could not fit "62.5" in the weight box, and a clipped decimal reads as a
                  // different number rather than as truncation. 13px fits four characters at 375px.
                  // Taller and larger now the Prev column is not stealing the width.
                  const cell = 'h-12 pixel-box text-[15px] text-center tnum min-w-0 px-0.5';
                  return (
                    <div key={si} className="mb-2 -mx-1 px-1 py-0.5" style={s.optional && !s.done ? { opacity: 0.6 } : null}>
                      {s.optional && !s.done && (
                        <div className="text-[11px] pl-11 mb-0.5" style={{ color: 'var(--muted)', fontWeight: 600 }}>
                          Optional: tick it if you have another set in you
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        {/* Tap the number to change what kind of set it is. Warm-ups stay out of the
                            volume maths; a drop set suppresses the rest timer. */}
                        <button onClick={() => setSetMenu(setMenu === ii + ':' + si ? null : ii + ':' + si)}
                          aria-label={'Set ' + workIndex + ' options. Currently ' + (SET_TYPES.find(x => x.v === type) || {}).full}
                          className="w-11 h-12 flex items-center justify-center shrink-0">
                          <span className="w-7 h-7 flex items-center justify-center pf text-[11px] tnum"
                            style={{
                              // The set number reads green alongside its tick, so a completed row is
                              // one colour from either end rather than a gold square and a gold tick
                              // with a cream row between them. The frame stays either way: losing it
                              // when done made the number jump a pixel as you ticked it.
                              background: s.done ? 'var(--good)' : 'var(--card)',
                              color: s.done ? '#ffffff' : (tone || 'var(--muted)'),
                              border: '2px solid ' + (s.done ? 'var(--border)' : (tone || 'var(--border)')),
                            }}>
                            {type === 'work' ? workIndex : (SET_TYPES.find(x => x.v === type) || {}).label}
                          </span>
                        </button>
                        {/* The placeholder is what you lifted last time, as a suggestion. Where
                            there is no last time the box stays EMPTY rather than offering "0": the
                            column is headed KG, and a nought sitting in it reads as a weight
                            somebody has already entered rather than as an invitation to type one. */}
                        <input type="number" inputMode="decimal" className={'flex-1 ' + cell} style={cellStyle}
                          value={s.weightKg ? Training.toMachine(s.weightKg, specOf(it.exerciseId)) : ''}
                          onFocus={e => { try { e.target.select(); } catch (_) {} }}
                          onChange={e => setField(ii, si, 'weightKg', Training.fromMachine(e.target.value, specOf(it.exerciseId)))}
                          placeholder={s.lastTime ? String(Training.toMachine(s.lastTime.weightKg, specOf(it.exerciseId))) : ''} />
                        <input type="number" inputMode="numeric" className={'flex-1 ' + cell} style={cellStyle}
                          value={s.reps == null ? '' : s.reps}
                          onFocus={e => { try { e.target.select(); } catch (_) {} }}
                          onChange={e => setField(ii, si, 'reps', e.target.value === '' ? null : +e.target.value)}
                          placeholder={tgt && Training.repAim(tgt) != null ? String(Training.repAim(tgt)) : (tgt && tgt.maxReps ? (s.lastTime && s.lastTime.reps ? String(s.lastTime.reps) : 'max') : (s.targetReps ? String(s.targetReps).split('-').pop() : ''))} />
                        {/* Nothing to ask for on a style where every set ends when the weight stops
                            moving: "how many did you leave" has one answer, and a column asking it
                            anyway is a column that makes people think they were allowed to leave
                            some. The space goes back to the two numbers that matter. */}
                        {!style.toFailure && (
                          <input type="number" inputMode="numeric" className={'w-11 ' + cell} style={cellStyle}
                            value={s.rir == null ? '' : s.rir}
                            onFocus={e => { try { e.target.select(); } catch (_) {} }}
                            onChange={e => setField(ii, si, 'rir', e.target.value === '' ? null : +e.target.value)}
                            placeholder={tgt ? String(tgt.rir) : ''} />
                        )}
                        {/* A ghost tick, visible before you press it, so the control announces what
                            it does. An empty box announced nothing. */}
                        <button onClick={() => toggleDone(ii, si)}
                          aria-label={s.done ? 'Set ' + (si + 1) + ' done, tap to undo' : 'Mark set ' + (si + 1) + ' done'}
                          className="w-11 h-11 pixel-box flex items-center justify-center text-[19px] font-bold shrink-0 transition-transform"
                          style={{
                            // Green, not gold. The design keeps gold for the one thing you are being
                            // asked to press next; a column of gold ticks for sets already behind you
                            // competed with Finish for the loudest colour on the screen.
                            // ...and gold for the one set that IS next: a tick on an empty row logs
                            // the numbers shown faintly in it, so this is the one-tap way to log a set.
                            background: s.done ? 'var(--good)' : si === activeSi ? 'var(--accent)' : 'var(--surface2)',
                            color: s.done ? '#ffffff' : si === activeSi ? 'var(--on-accent)' : 'var(--muted2)',
                            // Faint enough to read as an outline of what the button does rather than
                            // as a set already ticked. At 0.85 a card of untouched sets looked like a
                            // card of finished ones, which is the worst thing this screen can lie
                            // about - and it lied about it hardest on the very first set of a block.
                            opacity: s.done || si === activeSi ? 1 : 0.32,
                            transform: justDone === ii + ':' + si ? 'scale(1.12)' : 'scale(1)',
                          }}>
                          <Tick size={12} />
                        </button>
                      </div>
                      {/* One quiet line under each working row: what this set did last time (or, once
                          logged, how it compares), and what the row is FOR when that is not obvious.
                          It replaces a "Last time: a, b, c" summary above the table that you had to
                          match up with the rows by counting.

                          A back-off set is said out loud, with the weight it is under, because a
                          weight the app quietly lowered reads as a bug rather than as the protocol. */}
                      {(() => {
                        if ((s.type || 'work') === 'warmup') return null;
                        const fmt = kg => wStr(kg, it.exerciseId);
                        const parts = [];
                        let tone = 'var(--muted2)';
                        if (s.done) {
                          const c = vsLastTime(s, fmt);
                          if (s.pr) { parts.push('Record: ' + s.pr); tone = 'var(--good-ink)'; }
                          else if (c) { parts.push(c.text); if (c.tone === 'ahead') tone = 'var(--good-ink)'; }
                        } else {
                          if (s.lastTime && +s.lastTime.reps > 0) parts.push('Last time ' + (s.lastTime.weightKg > 0 ? fmt(s.lastTime.weightKg) : 'BW') + ' × ' + s.lastTime.reps);
                          if (style.toFailure && !s.optional) {
                            if (s.backOff) {
                              const top = Math.max(0, ...it.sets.filter(x => isWorkRow(x) && !x.backOff).map(x => +x.weightKg || 0));
                              parts.push(top > 0 ? 'back-off, 15% under your ' + fmt(top) + ' top set' : 'back-off, 15% lighter');
                            } else if (s.targetRir > 0) parts.push(s.targetRir + ' in the tank');
                          }
                        }
                        if (!parts.length) return null;
                        const text = parts.join(' · ');
                        return (
                          <div className="text-[11px] mt-0.5 pl-11 leading-snug tnum" style={{ color: tone, fontWeight: tone === 'var(--muted2)' ? 400 : 600 }}>
                            {text.charAt(0).toUpperCase() + text.slice(1)}
                          </div>
                        );
                      })()}
                      {/* Steppers on the set you are about to do, so most sets are a nudge and a tick
                          rather than a keyboard with chalk on your fingers. They start from what the
                          row shows, typed or faint, and step by the smallest jump this kit allows. */}
                      {si === activeSi && (() => {
                        const spec = specOf(it.exerciseId);
                        const step = Training.loadUnit(ex, spec) || 2.5;
                        const baseW = +s.weightKg || (s.lastTime ? +s.lastTime.weightKg || 0 : 0);
                        const baseR = s.reps != null && s.reps !== '' ? +s.reps : (tgt && Training.repAim(tgt) != null ? Training.repAim(tgt) : (s.lastTime ? s.lastTime.reps : 0)) || 0;
                        const btn = 'flex-1 h-10 text-[13px] tnum';
                        const bs = { background: 'var(--card)', color: 'var(--text2)', border: '2px solid var(--border)', fontWeight: 600 };
                        const stepLabel = String(Training.toMachine(step, spec));
                        return (
                          <div className="flex items-center gap-2 mt-1.5" data-no-drag>
                            <div className="w-11 shrink-0" />
                            <div className="flex-1 flex gap-1 min-w-0">
                              <button type="button" className={btn} style={bs} aria-label={'Weight down ' + stepLabel}
                                onClick={() => setField(ii, si, 'weightKg', Math.max(0, Math.round((baseW - step) * 100) / 100))}>−{stepLabel}</button>
                              <button type="button" className={btn} style={bs} aria-label={'Weight up ' + stepLabel}
                                onClick={() => setField(ii, si, 'weightKg', Math.round((baseW + step) * 100) / 100)}>+{stepLabel}</button>
                            </div>
                            <div className="flex-1 flex gap-1 min-w-0">
                              <button type="button" className={btn} style={bs} aria-label="One rep fewer"
                                onClick={() => setField(ii, si, 'reps', Math.max(0, baseR - 1))}>−1</button>
                              <button type="button" className={btn} style={bs} aria-label="One rep more"
                                onClick={() => setField(ii, si, 'reps', baseR + 1)}>+1</button>
                            </div>
                            {!style.toFailure && <div className="w-11 shrink-0" />}
                            <div className="w-11 shrink-0" />
                          </div>
                        );
                      })()}
                      {setMenu === ii + ':' + si && (
                        <div className="flex gap-1 flex-wrap mt-1 mb-2 pl-1">
                          {SET_TYPES.map(st => (
                            <button key={st.v} onClick={() => { setField(ii, si, 'type', st.v); setSetMenu(null); }}
                              className="pixel-box px-3 h-11 text-[11px]"
                              style={{
                                background: type === st.v ? 'var(--seg-on)' : 'var(--surface2)',
                                color: type === st.v ? 'var(--seg-on-text)' : 'var(--text2)',
                              }}>
                              {st.full}
                            </button>
                          ))}
                          <button onClick={() => { removeSet(ii, si); setSetMenu(null); }}
                            className="pixel-box px-3 h-11 text-[11px]" style={{ background: 'var(--surface2)', color: 'var(--danger)' }}>
                            Remove set
                          </button>
                        </div>
                      )}
                      {t.prefs.plateCalc !== false && Training.usesBar(ex) && s.weightKg > 0 && specOf(it.exerciseId).unit !== 'pin'
                        && (si === 0 || it.sets[si - 1].weightKg !== s.weightKg) && (
                        <button onClick={() => setPlateFor(plateFor === ii + ':' + si ? null : ii + ':' + si)}
                          className="text-[11px] pl-10 tnum text-left" style={{ color: 'var(--muted2)' }}>
                          {plateBarLine(s.weightKg, units)}
                        </button>
                      )}
                    </div>
                  );
                })}
                </div>

                {/* One quiet row under the table: another set, and everything else about this
                    movement (note, history, replace, sets and reps, setup...) in one menu. Three boxed
                    buttons here read as three decisions pending on every card. */}
                <div className="flex items-center justify-between mt-1">
                  <button onClick={() => addSet(ii)} className="text-[13px] px-1" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>+ Add set</button>
                  <button onClick={() => setMenuOpen(ii)} aria-label={'More for ' + (ex ? ex.name : 'this movement')}
                    className="text-[13px] px-1 flex items-center gap-1" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
                    More
                  </button>
                </div>

                {(noteOpen === it.exerciseId || exNotes[it.exerciseId]) && (
                  <input value={exNotes[it.exerciseId] || ''} onChange={e => setExNote(it.exerciseId, e.target.value)}
                    placeholder="e.g. seat 3, pin 6" autoFocus={noteOpen === it.exerciseId}
                    className="w-full pixel-box px-3 h-10 text-[12px] mt-2" style={{ background: 'var(--surface2)', color: 'var(--text)' }} />
                )}
              </div>
            )}
          </div>
        );
      }

      // Three bands: what is already logged (its own boxed row, a receipt), the one movement open
      // right now (its full card), and what has not been touched yet. That last band used to be N
      // more full-width boxes - readable, but a leg day with six accessories after the lead lift was
      // six decisions' worth of weight for zero decisions actually pending. It becomes one "Up next"
      // card of compact rows, which is what fixed that: the WEIGHT came from six framed boxes each
      // with its own shadow, not from six names.
      //
      // Those rows are now all shown. Folding everything past the second behind "+ 5 more" was
      // solving the same problem twice, and it cost more than it saved. What is left in a session is
      // the single most common thing to want to know mid-set - whether to push the pace, whether the
      // hard movement is still to come, whether to take the long rest - and the fold answered it
      // with a number that names nothing. It was also a disclosure whose own label gave no clue what
      // was behind it, and it hid the very rows it invited you to tap ("tap to jump"). Eight compact
      // rows are about 300px of a page you are already scrolling; the cost of showing them is scroll,
      // which is free, and the cost of hiding them was a decision.
      //
      // ...and every row stays in PROGRAMME ORDER. The bands used to be "finished, then open, then
      // the rest", which is only programme order while you work straight down the list. Open B1 with
      // A1 half done and B1 jumped above A1, A1 fell into "Up next" beneath it still wearing its full
      // prescription, and the letters down the left read B1, A1, B2, C1: the one guide to the order
      // on the screen contradicting itself. Now the open movement simply expands where it lives. What
      // comes before it is one compact "Earlier" card (finished rows and anything you have stepped
      // past), what comes after is "Up next", and A, B, C reads top to bottom at all times.
      //
      // During a drag the queued rows are shown in the drag's preview order, laid back into the slots
      // the queue occupies, so a row dragged past the open card moves to the other side of it.
      const isDone = (it) => { const w = it.sets.filter(isWorkRow); return w.length > 0 && w.every(s => s.done); };
      const queued = {};
      queueKeys.forEach(k => { queued[k] = true; });
      const byKey = {};
      items.forEach((it, ii) => { byKey[it._k] = { it, ii }; });
      let qi = 0;
      const shown = items.map(it => (queued[it._k] ? byKey[dnd.order[qi++]] : null) || byKey[it._k]);
      const before = focus >= 0 && items[focus] ? shown.slice(0, focus) : shown;
      const after = focus >= 0 && items[focus] ? shown.slice(focus + 1) : [];
      const row = ({ it, ii }) => renderRow(it, ii, true, queued[it._k] ? dnd.rowProps(it._k) : undefined);
      const group = (title, right, rows) => rows.length > 0 && (
        <div className="pixel-box mb-4 overflow-hidden" style={{ background: 'var(--card)' }}>
          <CardHead title={title} right={right} rightTone="muted" />
          {rows.map(row)}
        </div>
      );
      const leftBefore = before.filter(r => !isDone(r.it)).length;

      return (
        <>
          {focus >= 0 && items[focus]
            ? group('Earlier', leftBefore ? leftBefore + ' to come back to' : 'All done', before)
            : group(items.some(isDone) ? 'The session' : 'Up next', String(items.filter(it => !isDone(it)).length) + ' to do', before)}
          {focus >= 0 && items[focus] != null && renderRow(items[focus], focus, false)}
          {group('Up next', String(after.filter(r => !isDone(r.it)).length), after)}
        </>
      );
      })()}

      <Btn kind="ghost" className="w-full mb-4" onClick={() => setPicking(true)}>+ Add an exercise</Btn>

      {/* The count that used to sit here said "0 of 16 sets logged so far" three inches under the
          spine, which says the same thing permanently and in view. What is worth putting at the foot
          of the session is the one moment the main action changes: every set ticked, nothing left to
          do but finish. Finish otherwise stays in the header's MORE, where it belongs - it is an
          end-of-session tool and this is the end of the session. */}
      {/* ---- the end of the session, at the end of the list ----
          There is a way to finish here in BOTH states now. It used to appear only once every set was
          ticked, so the ordinary end of a session - you got six of eight movements done and the gym
          is closing - had nothing at the bottom of the screen at all, and the way out was a Finish
          buried in the header's MORE sheet. Scrolling to the end of the work and finding no way to
          say you are finished is the plainest kind of dead end.

          The two states are different KINDS of object, not loud and quiet versions of one. Every set
          ticked is a commit and takes the gold: it is the thing you came to do. Sets still open is a
          secondary path, and a gold Finish sitting under a card of empty rows is an invitation to
          stop early - so it gets the inset treatment and, more importantly, it states the score
          rather than asking a question. "20 of 26 ticked" is a fact you can act on; "are you sure?"
          on a button is a question asked before anybody has decided anything.

          The asking belongs one step later, and already happens: the confirm dialog names how many
          sets counted and promises that anything unticked stays on the session, which is the actual
          worry - that finishing early throws the rest away. It does not. */}
      {/* Pinned to the foot of the screen, so the way out is always one thumb away rather than at
          the end of an eight-movement scroll (the app's toast is already lifted clear of it). */}
      <div className="sticky bottom-0 z-10 -mx-5 px-5 pt-3 pb-3" style={{ background: 'var(--bg)', boxShadow: '0 -2px 0 0 var(--border)', paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
        {allWorkDone ? (
          <Btn className="w-full fade-in" onClick={() => setConfirmEnd(true)}>That is every set · finish</Btn>
        ) : (
          <Btn kind="ghost" className="w-full" onClick={() => setConfirmEnd(true)}>
            {doneSets ? 'Finish here · ' + doneSets + ' of ' + totalSets + ' sets ticked' : 'Finish without logging anything'}
          </Btn>
        )}
      </div>

      {/* Session notes and finishing both used to live here, at the bottom of the scroll: a titled
          panel and a full-width button sitting under every set on the way past. Both are
          end-of-session tools rather than mid-set ones, so both moved into the header's MORE sheet -
          "Session notes" opens the same field, and "Finish the session" was already there. What is
          worth keeping on the main screen is a plain word of where you stand, which used to be the
          finish button's second job. */}
      {/* ---- THE REST BAR ----
          Now the only thing pinned to the bottom, and only while it is running. The clock is big
          because it is read across a gym at arm's length, and the line beside it says what the rest
          is for: a countdown that does not name the next set makes you go back up and find it.

          Your buddy gets its breath back with you inside the ring, which is what RestRing was
          written for. The redesign that turned this into a bar took the ring off the screen and left
          the component behind it in the tree, rendered by nothing: a minute and a half of every set
          you rest, several times an hour, with the one animation in the app that was drawn for
          exactly that moment sat in a file. The digits stay - a ring is a shape, and the seconds are
          read across a gym. */}
      {rest && (
        <div className="fixed inset-x-0 bottom-0 max-w-md mx-auto z-30 border-t-[3px] fade-in px-3 pt-2.5 pb-2"
          style={{ background: 'var(--cardhead-bg)', borderColor: 'var(--border)', paddingBottom: 'calc(8px + env(safe-area-inset-bottom))' }}>
          {/* The countdown as a strip along the bar's top edge rather than a framed bar of its own
              underneath: the same information, without a third row covering the session. */}
          <div aria-hidden="true" className="absolute left-0 right-0" style={{ top: 0, height: 4, background: 'rgba(255,253,247,0.14)' }}>
            <div style={{
              height: '100%', background: 'var(--accent)', transition: 'width 1s linear',
              width: (rest.seconds > 0 ? Math.max(0, restLeft / rest.seconds * 100) : 0) + '%',
            }} />
          </div>
          {/* Two rows, because the five things on this bar do not share one.
              The ring, a 20px pixel clock and three 44px targets are all fixed-width and all
              non-negotiable - the clock is read across a gym, and the buttons are pressed one-handed
              with chalk on - which left the one flexible item, the line naming what is next, with
              about fifteen pixels. It wrapped to four lines of two or three characters and made the
              bar taller than the thing it was squeezing. Since the FLEX item is the one that has to
              give, give it the whole width instead: controls on one row, the sentence on the next.
              It is also the half of this bar you read rather than see, so a full-width line at a
              readable size is what it wanted in the first place. */}
          <div className="flex items-center gap-2.5">
            <RestRing left={restLeft} total={rest.seconds} db={db} />
            <span className="pf text-[20px] tnum shrink-0" role="timer"
              style={{ color: restLeft <= 0 ? 'var(--on-header-accent)' : 'var(--cardhead-text)' }}>
              {restLeft <= 0 ? 'GO' : fmtClock(restLeft)}
            </span>
            <span className="flex-1" />
            {/* The timer finishing was announced by a beep and a colour, both of which are no use to
                a screen reader. Only the transition is announced, never the count: a polite region
                on a per-second value would read the whole two minutes out loud. */}
            <span className="sr-only" aria-live="assertive">{restLeft <= 0 ? 'Rest over, next set' : ''}</span>
            {/* Pressed mid-set, one handed, phone on a bench, chalk on your fingers: the worst
                pointing conditions the app ever sees, so all three keep a real 44px target. */}
            <button onClick={() => setRest(r => r && Object.assign({}, r, { endsAt: r.endsAt - 10000 }))} aria-label="Ten seconds less rest"
              className="shrink-0 w-11 h-11 text-[12px]" style={{ border: '2px solid var(--cardhead-text)', color: 'var(--cardhead-text)' }}>−10</button>
            <button onClick={() => setRest(r => r && Object.assign({}, r, { endsAt: r.endsAt + 30000, seconds: r.seconds + 30, alerted: false }))} aria-label="Thirty seconds more rest"
              className="shrink-0 w-11 h-11 text-[12px]" style={{ border: '2px solid var(--cardhead-text)', color: 'var(--cardhead-text)' }}>+30</button>
            <button onClick={() => setRest(null)} aria-label="Skip rest"
              className="shrink-0 h-11 px-3 pf text-[11px] uppercase" style={{ border: '2px solid var(--accent)', background: 'var(--accent)', color: 'var(--on-accent)', letterSpacing: '0.06em' }}>Skip</button>
          </div>
          {/* The line you read while you are doing nothing else, so it carries the two facts worth
              having at that moment: what is next, and how much is left.

              What is next is a BUTTON. It was the one thing on this bar you might want to act on and
              it was text, so the way to your next set was to dismiss the timer, scroll, and find the
              card yourself. Resting is exactly when a tracker should be doing that for you.

              The time is the plan's own arithmetic over the sets still to do - the same sum behind
              "about 76 min" on the card you started from - and it is a fact, not a verdict. It reads
              off remaining WORK rather than off the clock, so a long chat with somebody at the water
              fountain does not turn into the app telling you that you are behind. */}
          <div className="mt-1.5 flex items-baseline gap-3">
            {rest.goIi != null ? (
              <button onClick={() => { goTo(rest.goIi); setRest(null); }}
                className="flex-1 min-w-0 text-left text-[12px] leading-snug truncate"
                style={{ color: 'var(--cardhead-text)', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                {rest.from ? 'Next: ' + rest.from : 'Next movement is ready'} &rsaquo;
              </button>
            ) : (
              <span className="flex-1 min-w-0 text-[12px] leading-snug truncate" style={{ color: 'var(--nav-off)' }}>
                {rest.from ? 'Next: ' + rest.from : 'That is the last of them'}
              </span>
            )}
            {minsLeft > 0 && (
              <span className="pf text-[11px] uppercase shrink-0 tnum" style={{ color: 'var(--nav-off)', letterSpacing: '0.08em' }}>
                ~{minsLeft} min left
              </span>
            )}
          </div>
        </div>
      )}

      {plateFor != null && (() => {
        const [pi, ps] = String(plateFor).split(':').map(Number);
        const s = items[pi] && items[pi].sets[ps];
        return s ? <PlateSheet weightKg={s.weightKg} units={units} onClose={() => setPlateFor(null)} /> : null;
      })()}
      {menuOpen != null && items[menuOpen] && (
        <ActionSheet kicker="Movement" title={(Training.byId(items[menuOpen].exerciseId, t.custom) || {}).name || 'This movement'}
          onClose={() => setMenuOpen(null)}
          actions={[
            // Note and History used to be their own buttons on every card. They are reached for
            // between sets, not during one, so they live with the movement's other options.
            { label: exNotes[items[menuOpen].exerciseId] ? 'Edit note' : 'Add a note', sub: exNotes[items[menuOpen].exerciseId] || 'Seat height, pin, how it felt', onClick: () => setNoteOpen(items[menuOpen].exerciseId) },
            Training.exerciseHistory(t.logs, items[menuOpen].exerciseId).length
              ? { label: 'History', sub: 'Every time you have done it', onClick: () => setPastFor(items[menuOpen].exerciseId) }
              : null,
            { label: 'Replace it', sub: 'Something else that does the same job, keeping your sets and reps', onClick: () => setSwapping(menuOpen) },
            // The prescription was readable on this screen and editable only back in the builder, so
            // "three sets is plenty today" meant leaving the session to change it. It is the most
            // common on-the-day edit there is and it belongs where the work is happening.
            {
              label: 'Sets and reps',
              sub: items[menuOpen].target
                ? Training.setsLabel(items[menuOpen].target) + ' × ' + Training.repLabel(items[menuOpen].target) + ' at ' + items[menuOpen].target.rir + ' RIR'
                : 'Set the prescription for today',
              disabled: !items[menuOpen].target,
              onClick: () => openTarget(menuOpen),
            },
            { label: 'Machine setup', sub: setupOf(items[menuOpen].exerciseId) || 'Seat height, pad position, handles. Shown before your first set.', onClick: () => setSetupFor(menuOpen) },
            { label: 'Machine units', sub: specOf(items[menuOpen].exerciseId).explicit ? Training.specLabel(specOf(items[menuOpen].exerciseId)) : 'Follows your settings (' + unitLabel(units) + '). Tap if this one reads in pounds, pins or plates.', onClick: () => setUnitsFor(menuOpen) },
            { label: 'Log warm-up sets', sub: 'Adds rows above the working sets', disabled: specOf(items[menuOpen].exerciseId).unit === 'pin', onClick: () => addWarmups(menuOpen) },
            items[menuOpen].superset
              ? { label: 'Break the superset', onClick: () => toggleSuperset(menuOpen) }
              : { label: 'Superset with the next', sub: 'No rest between them', disabled: !items[menuOpen + 1], onClick: () => toggleSuperset(menuOpen) },
            // Queued movements only: one you have finished is a record, and the one that is open is
            // already the one you are doing.
            menuOpen !== focus && queueKeys.indexOf(items[menuOpen]._k) >= 0
              ? { label: 'Do this one now', sub: 'Goes next. Anything you leave is still waiting for you after.', onClick: () => doNow(menuOpen) }
              : null,
            // keepOpen: several steps in a row is the normal use, and the sheet follows the movement.
            { label: 'Move earlier', disabled: menuOpen === 0, keepOpen: true, onClick: () => move(menuOpen, -1) },
            { label: 'Move later', disabled: menuOpen >= items.length - 1, keepOpen: true, onClick: () => move(menuOpen, 1) },
            { label: 'Remove from session', danger: true, onClick: () => removeExercise(menuOpen) },
          ]} />
      )}
      {/* Changing the prescription changes the SETS as well, or the number in the header and the
          number of rows underneath it disagree, which is the app arguing with itself. Rows already
          logged are never taken away: dropping a set you have done would delete work you did. */}
      {targetFor != null && items[targetFor] && items[targetFor].target && (() => {
        const row = items[targetFor];
        const canScope = !!(targetSnap && targetSnap.length);
        const plan = canScope ? targetSnap[0].target : null;
        const reach = canScope ? targetSnap.map(x => x.sessionId).filter((x, i, a) => a.indexOf(x) === i).length : 0;
        const toRest = (nt) => trainUpdate(update, (tr) => {
          const b = tr.blocks.filter(x => x.id === block.id)[0];
          if (b) Training.setTargetInBlock(b, session.id, row.id, nt, session.week || 1);
        });
        return (
          <TargetSheet row={row} name={(Training.byId(row.exerciseId, t.custom) || {}).name}
            onClose={() => { setTargetFor(null); setTargetSnap(null); }}
            scope={targetScope} reach={reach}
            keeps={plan ? Training.setsLabel(plan) + ' × ' + Training.repLabel(plan) : null}
            onScope={canScope ? (v) => {
              setTargetScope(v);
              if (v === 'rest') toRest(row.target);
              else trainUpdate(update, (tr) => { const b = tr.blocks.filter(x => x.id === block.id)[0]; if (b) Training.restoreTargets(b, targetSnap); });
            } : null}
            onChange={(patch) => {
              // Changing the prescription changes the SETS as well, or the number in the header and
              // the rows underneath disagree. Rows already logged are never taken away.
              const nt = Training.patchTarget(row.target, patch);
              mutate(n => {
                const it2 = n[targetFor];
                const before = it2.target && it2.target.sets;
                it2.target = nt;
                if (nt.sets !== before) {
                  const work = it2.sets.filter(s => (s.type || 'work') !== 'warmup' && !s.optional);
                  const want = Math.max(work.filter(s => s.done).length, nt.sets);
                  while (work.length > want) { const drop = work.pop(); it2.sets.splice(it2.sets.indexOf(drop), 1); }
                  while (work.length < want) {
                    const last = work[work.length - 1] || { type: 'work' };
                    const nrow = Object.assign({}, last, { done: false, reps: null, rir: null, type: 'work', optional: false });
                    const at = work.length ? it2.sets.indexOf(last) + 1 : it2.sets.length;
                    it2.sets.splice(at, 0, nrow); work.push(nrow);
                  }
                }
              });
              if (canScope && targetScope === 'rest') toRest(nt);
            }} />
        );
      })()}

      {/* The session's own options, off the header. Everything here is about the whole session
          rather than one movement, which is why it was homeless before: adding a movement was a
          button at the bottom of the list and the rest had nowhere to live at all.

          Its kicker carries the clock the header used to. A session being corrected says so instead:
          the hour since you opened it is not a fact about the day it happened. */}
      {sessionMenu && (
        <ActionSheet kicker={past ? 'Session · editing' : 'Session · ' + fmtClock(elapsed) + ' elapsed'}
          title={session ? session.name : 'Empty session'} onClose={() => setSessionMenu(false)}
          actions={[
            { label: 'Add a movement', sub: 'Something you did that is not in the plan', onClick: () => setPicking(true) },
            { label: 'Session notes', sub: notes ? 'Written' : 'How it felt, what to change next week', onClick: () => { setSessionMenu(false); setNotesOpen(true); } },
            {
              label: t.prefs.restTimer === false ? 'Turn the rest timer on' : 'Turn the rest timer off',
              sub: t.prefs.restTimer === false ? 'A countdown starts when you tick a set' : 'No countdown when you tick a set',
              onClick: () => {
                const on = t.prefs.restTimer === false;
                trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { restTimer: on }); });
                if (!on) setRest(null);
                showToast && showToast(on ? 'Rest timer on.' : 'Rest timer off.');
              },
            },
            past
              ? { label: 'Save and close', sub: doneSets + (doneSets === 1 ? ' set' : ' sets') + ' on this session', onClick: () => setConfirmEnd(true) }
              : { label: 'Finish the session', sub: doneSets ? doneSets + (doneSets === 1 ? ' set' : ' sets') + ' saved' : 'Nothing ticked, so nothing saved', onClick: () => setConfirmEnd(true) },
            // Now literally true: the session stays open and the Train tab carries it back.
            { label: past ? 'Close' : 'Step out for now', sub: 'Everything ticked is already saved. The session stays open on the Train tab.', onClick: onExit },
          ]} />
      )}

      {/* The notes field, off the header rather than a card sitting under every set on the way past.
          Same field, same prompt, one more tap than before and mid-set zero times. */}
      {notesOpen && (
        <ActionSheet kicker="Session" title="Notes" onClose={() => setNotesOpen(false)}
          actions={[{ label: 'Done', onClick: () => setNotesOpen(false) }]}>
          <textarea value={notes} onChange={e => { setNotes(e.target.value); persist(null, e.target.value); }} rows={3} autoFocus
            placeholder="How the session felt, anything that hurt, what to change next week."
            className="w-full px-3 py-3 text-[13px]" style={{ border: '2px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)' }} />
        </ActionSheet>
      )}

      {pr && <PRFlash pr={pr} db={db} units={units} onClose={() => setPr(null)} />}
      {signOff && <SessionSignOff db={db} facts={signOff} units={units} onDone={onFinish} />}
      {help && <TrainHelp topic={help} db={db} onClose={() => setHelp(null)}
        onHideForGood={() => { trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { hideHelp: true }); }); setHelp(null); }} />}
      {unitsFor != null && items[unitsFor] && (
        <MachineUnitsSheet
          name={(Training.byId(items[unitsFor].exerciseId, t.custom) || {}).name || 'This movement'}
          spec={specOf(items[unitsFor].exerciseId)} where={gym ? gym.name : null}
          guess={Training.guessLoadUnit(t.logs, items[unitsFor].exerciseId, t.custom)}
          onSave={(spec) => saveSpec(unitsFor, spec)}
          onConvert={(mode) => {
            const exId = items[unitsFor].exerciseId;
            let n = 0;
            trainUpdate(update, (tr) => { n = Training.relabelLoads(tr.logs, exId, mode); });
            showToast && showToast(n ? n + ' past ' + (n === 1 ? 'set' : 'sets') + ' relabelled.' : 'Nothing to relabel.');
          }}
          onClose={() => setUnitsFor(null)} />
      )}
      {setupFor != null && items[setupFor] && (
        <MachineSetupSheet
          name={(Training.byId(items[setupFor].exerciseId, t.custom) || {}).name || 'This machine'}
          current={setupOf(items[setupFor].exerciseId)} where={gym ? gym.name : null}
          onSave={(text) => saveSetup(setupFor, text)} onClose={() => setSetupFor(null)} />
      )}
      {pastFor && <PastSets db={db} update={update} showToast={showToast} exerciseId={pastFor} spec={specOf(pastFor)} onClose={() => setPastFor(null)} />}
      {picking && <ExercisePicker db={db} update={update} onPick={addExercise} onClose={() => setPicking(false)} />}
      {slotFor != null && items[slotFor] && items[slotFor].slot && Training.slotOf(items[slotFor].slot.key) && (
        <SlotSheet db={db} update={update} gym={gym} current={items[slotFor].slot.answered ? items[slotFor].exerciseId : null}
          slot={Object.assign({ key: items[slotFor].slot.key }, Training.slotOf(items[slotFor].slot.key))}
          where={past || !session ? null : 'Changes this session and the rest of ' + ((block && block.name) || 'the programme') + ' from this week.'}
          onPick={(id, remember) => pickSlot(slotFor, id, remember)} onClose={() => setSlotFor(null)} />
      )}
      {stationFor != null && items[stationFor] && (
        <StationSheet db={db} update={update} block={block} line={items[stationFor]} gym={gym}
          onPick={(id) => pickStation(stationFor, id)} onClose={() => setStationFor(null)} />
      )}
      {swapping != null && (
        <ExercisePicker db={db} update={update} title="Replace movement"
          basedOn={items[swapping] && items[swapping].exerciseId}
          offer={Training.replacementsFor(items[swapping] || {}, {
            style: block && block.style, custom: t.custom,
            equipment: gym ? Training.gymEquipment(gym).equipment : t.prefs.equipment,
            dislikes: t.prefs.dislikes,
            currentExerciseIds: items.map(x => x.exerciseId),
          })}
          onPick={(id) => { swapExercise(swapping, id); setSwapping(null); }}
          onClose={() => setSwapping(null)} />
      )}
      {/* The weeks already trained are never touched: they are a record of what you actually did, and
          rewriting them to match a decision made afterwards would make your own history lie. */}
      {swapScope && (() => {
        const from = Training.byId(swapScope.from, t.custom), to = Training.byId(swapScope.to, t.custom);
        return (
          <ActionSheet kicker="Replace" title={(to ? to.name : 'That') + ' instead of ' + (from ? from.name : 'it')}
            onClose={() => setSwapScope(null)}
            actions={[
              { label: 'Just today', sub: 'The programme keeps ' + (from ? from.name : 'the original') },
              swapScope.offer && {
                label: 'Always at ' + gym.name,
                sub: 'Any plan that asks for ' + (from ? from.name : 'it') + ' gets ' + (to ? to.name : 'this') + ' here. The programme itself is not changed.',
                onClick: () => {
                  rememberAtGym(update, gym.id, swapScope.planId, swapScope.to);
                  showToast && showToast((to ? to.name : 'It') + ' is your ' + (from ? from.name : 'machine') + ' at ' + gym.name + ' now.');
                },
              },
              swapScope.reach > 1 && {
                label: 'The rest of the programme',
                sub: 'Changes ' + swapScope.reach + ' sessions from this week on. Weeks you have trained stay as they were.',
                onClick: () => {
                  trainUpdate(update, (tr) => {
                    const i = tr.blocks.findIndex(b => b.id === block.id);
                    if (i >= 0) Training.swapSlotInBlock(tr.blocks[i], session.id, swapScope.itemId, swapScope.to, swapScope.week);
                  });
                  showToast && showToast((to ? to.name : 'Changed') + ' for the rest of the programme.');
                },
              },
            ]} />
        );
      })()}
      {confirmEnd && (
        <ConfirmDialog title={past ? 'Save these changes?' : 'Finish this session?'}
          body={doneSets ? doneSets + ' sets counted. Anything you did not tick stays on the session, unticked, so you can come back and tick it.' : 'You have not ticked any sets, so nothing will be saved.'}
          confirmLabel={past ? 'Save' : 'Finish'} confirmKind="primary"
          onConfirm={finish} onClose={() => setConfirmEnd(false)} />
      )}
    </div>
  );
}

// One piece of the prescription, with the jargon explained right where it appears. A "?" next to
// "2110 tempo" is worth more than a glossary nobody opens, because the question is only ever asked
// at the moment you are looking at the number.
// The "?" earns its place the first few times and becomes wallpaper after that, so it can be turned
// off for good from inside the explainer it opens. The label stays tappable either way, so the
// explanation is never actually lost, it just stops shouting.
/* ---- your buddy trains with you --------------------------------------------------------------
   The single most on-brand thing available in this module, and it costs no new mechanic and no new
   art: the buddy stands in the corner of the movement you are working on and does the rep when you
   tick it. It drops and springs for a squat, lunges for a press, pulls away for a row, using strips
   the sprite pack already ships.

   Driven off the tick rather than a timer, so it moves when you move and is otherwise perfectly
   still. That distinction is the whole point: a sprite bouncing away on its own in the middle of a
   set is decoration and would be the first thing anyone asked us to turn off. This is company.

   Honours prefers-reduced-motion by simply not playing the one-shot, and an unhatched egg does not
   pretend to lift. */
const PATTERN_ANIM = {
  squat: 'jump', hinge: 'jump', lunge: 'kick',
  horizPress: 'bite', vertPress: 'bite',       // a press is a drive away from the body
  horizPull: 'avoid', vertPull: 'avoid',       // a pull is a drive back toward it
  carry: 'move', core: 'dash', isolation: 'bite',
};
/* The buddy in the session header: framed, idling, and doing the rep with you when you tick a set.
   It used to stand at the end of the prescription row inside the open card, which meant two things
   went wrong at once. It only existed on whichever movement happened to be open, so between
   exercises and while resting the one character in the app was absent from the screen it should own
   most. And three cues plus the prescription plus a 36px sprite do not fit a 375px row, so it hung
   over the card border. In the header it is on screen for the whole hour and has room of its own.

   Driven off the tick rather than a timer, so it moves when you move and is otherwise perfectly
   still. That distinction is the whole point: a sprite bouncing away on its own mid-set is
   decoration and would be the first thing anyone asked us to turn off. This is company. Honours
   prefers-reduced-motion by not playing the one-shot, and an unhatched egg does not pretend to lift. */
function SessionBuddy({ db, pattern, trigger }) {
  const [rep, setRep] = useState(0);
  useEffect(() => { if (trigger > 0) setRep(trigger); }, [trigger]);
  const buddy = (db && db.buddy) || {};
  if (buddy.hatched === false) return null;   // an egg does not come to the gym
  const species = buddy.species || 'doux';
  const move = PATTERN_ANIM[pattern] || 'jump';
  let palette = buddy.palette || 'female';
  // Some male colourways ship without these strips. Falling back keeps the buddy on screen rather
  // than requesting a 404 and leaving a hole where it was standing.
  if (!spriteHasAnim(palette, species, 'base', move) || !spriteHasAnim(palette, species, 'base', 'idle')) palette = 'female';
  const playing = rep > 0 && rep === trigger && !prefersReducedMotion();
  const anim = playing ? move : 'idle';
  return (
    <span className="shrink-0 flex items-center justify-center overflow-hidden" aria-hidden="true"
      style={{ width: 30, height: 30, lineHeight: 0, background: 'var(--cardhead-bg)', border: '2px solid var(--border)' }}>
      <SpriteSheet key={anim + ':' + rep} palette={palette} species={species} group="base" anim={anim}
        px={1.1} fps={playing ? 9 : BUDDY_IDLE_FPS} loop={!playing}
        onEnd={playing ? () => setRep(0) : undefined} />
    </span>
  );
}


/* The prescription line carries up to three of these, and each used to end in a solid accent-filled
   "?" chip: three neon squares in a row on the busiest card in the app, shouting louder than the
   numbers they were explaining. Outlined now, with accent text, so the badge reads as a footnote
   marker rather than as a third thing competing for the eye.

   The chip was also 20 square, which is under the 24 CSS pixel floor in WCAG 2.2 (SC 2.5.8) and
   well under the 44 that anything tapped mid-set should be. The visible mark stays small; `hit`
   grows the real target to 44 behind it. */
/* One prescription cue. `Session.dc.html` draws these as framed chips - the box IS the affordance,
   so the separate "?" bubble beside every one of them goes: three cues meant three labels and three
   question marks fighting for a 375px row, and the pair wrapped "2 RIR" onto two lines. Tapping the
   chip still opens the explainer, which is what the "?" was for. */
// A Banner (DESIGN.md, Components): live context as a --sunk strip with one line and two text
// actions. The yes is the bolder of the two; neither is gold, which stays with the screen's primary.
function SessionBanner({ text, yes, no, onYes, onNo }) {
  return (
    <div className="mb-4 pl-3 pr-1 pt-2.5" style={{ background: 'var(--sunk)' }}>
      <div className="text-[13px] leading-snug pr-2">{text}</div>
      <div className="flex justify-end items-center">
        <button onClick={onNo} className="px-2 text-[13px]" style={{ color: 'var(--muted)', minHeight: 44 }}>{no}</button>
        <button onClick={onYes} className="px-2 text-[13px]" style={{ color: 'var(--link)', fontWeight: 700, minHeight: 44 }}>{yes}</button>
      </div>
    </div>
  );
}

// The count said as words, because "3 sets" in a sentence reads as a table cell. Past five the
// figure is clearer than the word.
function setWords(n) {
  const w = ['No sets', 'One set', 'Two sets', 'Three sets', 'Four sets', 'Five sets'][n];
  return w || n + ' sets';
}
// A chip naming the line's effort target, tempo or rest. A LABEL, so Plex and sentence case:
// DESIGN.md keeps Silkscreen for numbers you track, and this used to be `.pf.tnum`, which set "To
// failure" in the pixel numeral face in capitals.
function MetaBit({ label, onHelp, muted, hideHelp }) {
  return (
    <button onClick={hideHelp ? undefined : onHelp} aria-label={hideHelp ? label : 'What does ' + label + ' mean?'}
      className="pf text-[12px] shrink-0 whitespace-nowrap px-2 py-2"
      style={{ border: '2px solid var(--border)', background: 'var(--surface2)',
        color: muted ? 'var(--muted)' : 'var(--text)' }}>{label}</button>
  );
}

// The explainers behind every "?" on the session screen.
function TrainHelp({ topic, db, onClose, onHideForGood }) {
  useBackClose(onClose);
  const t = tdb(db);
  let title = '', body = '', subject = null;
  if (topic === 'failure') {
    title = 'To failure';
    body = 'The LAST set of a movement ends when the weight stops moving, not when it gets hard. Where a movement has two sets, the first stops a rep short on anything you could get hurt failing - a squat, a press - and goes all the way on isolation, where failing a cable curl costs you nothing. That is only a sane instruction because there are so few sets: one or two per movement, four to ten a muscle a week. The first week of a block sits a rep or two further back on everything, and it is not a formality: it is what lets the next five weeks be this hard. Stop if your form breaks rather than grinding a rep that has already gone wrong, and take the machine or cable version where there is one - failing safely is the whole reason this style leans on guided kit.';
  } else if (topic === 'rir') {
    title = 'Reps in reserve';
    body = 'How many more reps you should have left when you rack it. Two RIR means you could have done two more and stopped. It is a better instruction than "to failure", because taking every set to the limit buys fatigue faster than it buys muscle, and the number walks down as the programme goes on so the hard weeks land when you are ready for them.';
  } else if (topic === 'rest') {
    title = 'Rest';
    body = 'How long to leave between sets. Short rests do not make a set count for more, they just make the next one worse, so on the big compounds take the time. The timer starts on its own when you tick a set, and stays quiet after a drop set or mid-superset where the point is to keep going.';
  } else if (String(topic).indexOf('tempo:') === 0) {
    const parts = Training.tempoParts(String(topic).slice(6));
    title = 'Tempo ' + String(topic).slice(6);
    body = (parts ? parts.text + ' ' : '') + 'Four numbers: lowering, pause at the stretch, lifting, pause at the top. The lowering is the half that matters most, and it is the half people rush. Slowing it down is usually worth more than adding weight.';
  } else if (String(topic).indexOf('why:') === 0) {
    const ex = Training.byId(String(topic).slice(4), t.custom);
    // The heading stays a fixed label and the movement's NAME goes underneath in the body face. The
    // pixel font runs about a full em per character and has no narrow forms, so a name the library
    // holds - "Smith machine bench press (close grip)" is thirty-eight characters - wraps a 12px
    // heading to three lines. Labels and short fixed strings only: the rule that fixed six other
    // places in this module, and this was the seventh.
    title = 'Why this movement';
    subject = ex ? ex.name : null;
    const cue = Training.cueSource(ex, t.custom);
    body = [cue ? (cue.from ? 'From ' + cue.from + ': ' : '') + cue.text : null, Training.whyFor(ex)].filter(Boolean).join('\n\n');
  }
  return (
    <div role="dialog" aria-modal="true" aria-label="Explainer" className="fixed inset-0 z-[86] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm pixel-box p-5 fade-in max-h-[80vh] overflow-y-auto" style={{ background: 'var(--card)' }} onClick={e => e.stopPropagation()}>
        <h2 className={'pf text-[12px] ' + (subject ? 'mb-1' : 'mb-4')}>{title}</h2>
        {subject && <div className="text-[15px] font-bold leading-tight mb-4">{subject}</div>}
        <div className="text-[13px] leading-relaxed mb-4 whitespace-pre-wrap" style={{ color: 'var(--text2)' }}>{body}</div>
        <Btn kind="ghost" className="w-full" onClick={onClose}>Got it</Btn>
        {!t.prefs.hideHelp && onHideForGood && (
          <button onClick={onHideForGood} className="w-full py-3 text-[12px] mt-1" style={{ color: 'var(--muted)' }}>
            Stop showing the question marks
          </button>
        )}
      </div>
    </div>
  );
}

// How this machine is set up for you. Seat heights and pad positions differ between makers and are
// the first thing forgotten, and a session note is the wrong home for them: it is per session, and
// this is per machine.
function MachineSetupSheet({ name, current, where, onSave, onClose }) {
  const [text, setText] = useState(current || '');
  return (
    <Sheet title="Machine setup" onClose={onClose}>
      <div className="text-[13px]" style={{ color: 'var(--muted)' }}>{name}</div>
      <Field label="Your settings" hint="Shown above your first set, then out of the way.">
        <TextInput value={text} maxLength={120} onChange={e => setText(e.target.value)} placeholder="Seat 4, back pad 2, neutral handles" />
      </Field>
      <div className="text-[12px]" style={{ color: 'var(--muted2)' }}>{where ? 'Saved for this machine at ' + where + '.' : 'Saved with this movement.'}</div>
      <Btn onClick={() => { onSave(text); onClose(); }}>Save</Btn>
    </Sheet>
  );
}

// What the machine in front of you actually shows. A stack that reads in pounds, a pin you move by
// hand, plates you load a side at a time: each is a different kind of number, and the app cannot
// tell which from the name. So it asks once, remembers it for this machine at this gym, and from
// then on types, shows and steps in the machine's own terms.
const STEPS = { kg: [1, 1.25, 2.5, 5], lb: [2.5, 5, 10, 15], pin: [1] };
function MachineUnitsSheet({ name, spec, where, guess, onSave, onConvert, onClose, z }) {
  const [unit, setUnit] = useState(spec.unit);
  const [step, setStep] = useState(spec.step);
  const [side, setSide] = useState(!!spec.perSide);
  const steps = STEPS[unit];
  const stepNow = steps.indexOf(step) !== -1 ? step : steps[Math.min(1, steps.length - 1)];
  const guessWords = guess === 'lb' ? 'pounds' : guess === 'pin' ? 'pin positions' : null;
  return (
    <Sheet title="Machine units" onClose={onClose} z={z}>
      <div className="text-[13px]" style={{ color: 'var(--muted)' }}>
        {name}. Pick what its own display or stack plate says, and the box, the history and the next
        weight all use it.
      </div>
      <Seg value={unit} onChange={(u) => { setUnit(u); setStep(STEPS[u][Math.min(1, STEPS[u].length - 1)]); }}
        options={[{ v: 'kg', l: 'kg' }, { v: 'lb', l: 'lb' }, { v: 'pin', l: 'Pin' }]} />
      <div>
        <SheetLabel>{unit === 'pin' ? 'One move is' : 'Smallest jump'}</SheetLabel>
        <Seg value={stepNow} onChange={setStep} options={steps.map(v => ({ v: v, l: unit === 'pin' ? '1 pin' : v + ' ' + unit }))} />
      </div>
      {unit !== 'pin' && <RowToggle label="Plates, one side at a time" on={side} onClick={() => setSide(!side)} />}
      {guessWords && (
        <SheetBox className="p-3">
          <div className="text-[13px]" style={{ color: 'var(--text2)' }}>
            The numbers you have logged on this look like {guessWords}. Relabel the past sessions to match?
          </div>
          <div className="mt-2"><Btn kind="ghost" onClick={() => { onConvert(guess); }}>Relabel past sessions</Btn></div>
        </SheetBox>
      )}
      <div className="text-[12px]" style={{ color: 'var(--muted2)' }}>
        {where ? 'Saved for this machine at ' + where + '.' : 'Saved with this movement.'}
      </div>
      <Btn onClick={() => { onSave({ unit: unit, step: stepNow, perSide: unit !== 'pin' && side }); onClose(); }}>Save</Btn>
    </Sheet>
  );
}

// Every previous session of this movement, newest first. The question in the gym is never "what is
// my all-time best", it is "what did I do last time, and the time before".
function PastSets({ db, update, showToast, exerciseId, spec, onClose }) {
  useBackClose(onClose);
  const t = tdb(db);
  const units = t.prefs.units;
  const ex = Training.byId(exerciseId, t.custom);
  const logs = t.logs.slice().sort((a, b) => (a.dateISO < b.dateISO ? 1 : -1));
  // On a bodyweight movement, sets that look like the person typed their own weight in to make it
  // count. Flagged, and fixed only when they say so.
  const isBw = isBodyweightLift(exerciseId, t.custom);
  const maybeBw = (s, dateISO) => isBw && Training.looksLikeBodyweight(s, bodyWeightOn(db, dateISO));
  const flagged = isBw ? t.logs.reduce((n, l) => n + (l.sets || []).filter(s => s.exerciseId === exerciseId && s.done && maybeBw(s, l.dateISO)).length, 0) : 0;
  // Which sets were records ON THE DAY. Scrolling back through your sessions should show where the
  // good days were, not just a wall of numbers, and "that was a best at the time" stays true even
  // after you have since beaten it.
  const rows = logs.map(l => {
    const sets = (l.sets || []).filter(s => s.exerciseId === exerciseId && s.done && (!s.type || s.type === 'work'));
    if (!sets.length) return null;
    const prIdx = {};
    Training.prsInLog(t.logs, l).forEach(p => { if (p.exerciseId === exerciseId) prIdx[p.setIndex] = p; });
    // prsInLog indexes against the log's FULL set list, so map back through it to find which of the
    // filtered rows earned one.
    const all = l.sets || [];
    const marks = sets.map(s => prIdx[all.indexOf(s)] || null);
    return { dateISO: l.dateISO, sets, marks };
  }).filter(Boolean).slice(0, 12);
  return (
    <div role="dialog" aria-modal="true" aria-label="Recent sets" className="fixed inset-0 z-[86] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm pixel-box p-5 fade-in max-h-[80vh] overflow-y-auto" style={{ background: 'var(--card)' }} onClick={e => e.stopPropagation()}>
        {/* Same rule as everywhere else: the pixel face carries the label, the body face carries the
            name. This heading was setting whatever the library calls a movement in Press Start 2P. */}
        <div className="pf text-[11px] uppercase mb-1" style={{ color: 'var(--muted)' }}>Recent sets</div>
        <h2 className="text-[15px] font-bold leading-tight mb-4">{ex ? ex.name : 'This movement'}</h2>
        {rows.length === 0 && <div className="text-[13px]" style={{ color: 'var(--muted)' }}>You have not logged this one yet.</div>}
        {flagged > 0 && update && (
          <div className="mb-3 p-3" style={{ background: 'var(--surface2)' }}>
            <div className="text-[12px] mb-2" style={{ color: 'var(--text2)' }}>
              {flagged} of these {flagged === 1 ? 'looks' : 'look'} like your own weight typed in. If that is what they are, they are counted as bodyweight with nothing added.
            </div>
            <Btn kind="ghost" onClick={() => {
              let n = 0;
              trainUpdate(update, (tr, d) => { n = Training.retagBodyweight(tr.logs, exerciseId, (iso) => bodyWeightOn(d, iso)); });
              showToast && showToast(n + ' set' + (n === 1 ? '' : 's') + ' counted as bodyweight.');
            }}>Those were my bodyweight</Btn>
          </div>
        )}
        {rows.map((r, i) => (
          <div key={i} className="py-2 border-t" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2 mb-2">
              <span className="pf text-[11px] uppercase" style={{ color: 'var(--accent-ink)' }}>{r.dateISO}</span>
              {r.marks.some(Boolean) && (
                <span className="pf text-[11px] uppercase px-2 py-0.5" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>PR</span>
              )}
            </div>
            <div className="flex gap-2 flex-wrap">
              {r.sets.map((s, j) => {
                const mark = r.marks[j];
                return (
                  <span key={j} className="text-[12px] tnum px-2 py-1" style={{
                    background: mark ? 'color-mix(in srgb, var(--accent) 22%, var(--surface2))' : 'var(--surface2)',
                    color: mark ? 'var(--accent-ink)' : 'var(--text2)',
                    fontWeight: mark ? 700 : 400,
                  }}>
                    {mark ? <Spark size={12} /> : null}{mark ? ' ' : ''}{+s.bwKg > 0
                      ? (s.weightKg > 0 ? 'BW + ' + Training.toMachine(s.weightKg, spec) + machineSuffix(spec, units) : s.weightKg < 0 ? 'BW − ' + Training.toMachine(-s.weightKg, spec) + machineSuffix(spec, units) : 'BW')
                      : Training.toMachine(s.weightKg, spec) + machineSuffix(spec, units)}{maybeBw(s, r.dateISO) ? ' (bodyweight?)' : ''} × {s.reps}{s.rir != null ? ' @' + s.rir : ''}
                  </span>
                );
              })}
            </div>
            {r.marks.filter(Boolean).map((m, k) => (
              <div key={k} className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>{m.label}</div>
            ))}
          </div>
        ))}
        <Btn kind="ghost" className="w-full mt-4" onClick={onClose}>Close</Btn>
      </div>
    </div>
  );
}

// A countdown ring rather than a bar: it reads as "time left" at a glance from arm's length, which
// is the distance this gets looked at from.
/* The rest timer is a character, not a clock.
   Between sets you are looking at this bar and nothing else, for anything from sixty seconds to
   three minutes, several times an hour. It was a ring and two digits. Now your buddy sits inside the
   ring and gets its breath back with you: a slow, heavy idle while there is time, pacing in the last
   ten seconds, and up on its feet the moment the rest is done.

   The ring is untouched in meaning. It is the thing you are actually reading, so it stays the outer
   edge and only gained a passenger. Nothing here changes when the timer fires or what it says. */
function RestRing({ left, total, db }) {
  const size = 46, r = 20, c = 2 * Math.PI * r, mid = size / 2;
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  const done = left <= 0;
  const buddy = (db && db.buddy) || {};
  // An unhatched egg has no legs to pace on, so it wobbles in its group's own strip exactly as it
  // does everywhere else rather than borrowing a dino's animation.
  const hatched = buddy.hatched !== false;
  const species = buddy.species || 'doux';
  let palette = buddy.palette || 'female';
  // Some male colourways ship without the movement strips; fall back to the complete one rather than
  // requesting a 404 and leaving an empty ring.
  if (!spriteHasAnim(palette, species, 'base', 'move')) palette = 'female';
  const anim = done ? 'jump' : left <= 10 ? 'move' : 'idle';
  // Breathing, not performing: the resting idle runs slower than the buddy's normal pace, and only
  // picks up when the clock does.
  const fps = done ? 10 : left <= 10 ? 8 : 3;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={'0 0 ' + size + ' ' + size} className="absolute inset-0">
        <circle cx={mid} cy={mid} r={r} fill="none" stroke="var(--track)" strokeWidth="3" />
        <circle cx={mid} cy={mid} r={r} fill="none" stroke={left <= 10 ? 'var(--good)' : 'var(--accent)'} strokeWidth="3"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform={'rotate(-90 ' + mid + ' ' + mid + ')'} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center" style={{ lineHeight: 0 }}>
        {hatched
          ? <SpriteSheet key={anim} palette={palette} species={species} group="base" anim={anim} px={1.4} fps={fps} />
          : <SpriteSheet {...buddyStageSprite(0, buddy)} px={1.4} />}
      </div>
    </div>
  );
}

// One line of plate maths under the weight box. Full breakdown on tap.
function plateBarLine(weightKg, units) {
  const r = Training.plateBreakdown(weightKg, { units });
  if (!r.ok) {
    if (r.reason === 'under_bar') return 'lighter than the bar';
    return 'closest you can load: ' + toDisplayWeight(r.achievable, units) + unitLabel(units);
  }
  if (!r.perSide.length) return 'empty bar';
  return 'per side: ' + r.perSide.map(p => (p.count > 1 ? p.count + '×' : '') + p.plate).join(' + ');
}

function PlateSheet({ weightKg, units, onClose }) {
  useBackClose(onClose);
  const r = Training.plateBreakdown(weightKg, { units });
  return (
    <div role="dialog" aria-modal="true" aria-label="Loading the bar" className="fixed inset-0 z-[86] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm pixel-box p-5 fade-in" style={{ background: 'var(--card)' }} onClick={e => e.stopPropagation()}>
        <h2 className="pf text-[12px] mb-1">Loading the bar</h2>
        <div className="text-[17px] font-bold tnum mb-1">{toDisplayWeight(weightKg, units)}{unitLabel(units)}</div>
        <div className="text-[12px] mb-4" style={{ color: 'var(--muted)' }}>
          {toDisplayWeight(r.barKg, units)}{unitLabel(units)} bar, plus each side:
        </div>
        {r.ok && r.perSide.length > 0 ? (
          <div className="flex gap-2 flex-wrap mb-4">
            {r.perSide.map((p, i) => (
              <span key={i} className="pixel-box px-3 py-2 text-[14px] tnum" style={{ background: 'var(--surface2)' }}>
                {p.count > 1 ? p.count + ' × ' : ''}{p.plate}
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[13px] mb-4" style={{ color: 'var(--warn)' }}>
            {r.reason === 'under_bar'
              ? 'That is lighter than an empty bar.'
              : 'You cannot make that exactly. The closest is ' + toDisplayWeight(r.achievable, units) + unitLabel(units) + '.'}
          </div>
        )}
        <Btn kind="ghost" className="w-full" onClick={onClose}>Close</Btn>
      </div>
    </div>
  );
}

// The end of a rest. Sound and a buzz while the app is in front of you; a notification when it is
// not. Worth being straight about the limit: an installed PWA cannot reliably wake itself on iOS,
// so on an iPhone with the screen off the alert may arrive late or not at all. The countdown itself
// is always correct on return, because it is stored as an end timestamp rather than a tick count.
function restAlert(prefs) {
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (_) {}
  if (prefs && prefs.restSound === false) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const beep = (at, freq) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq; o.type = 'square';
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.16);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.2);
    };
    beep(0, 880); beep(0.2, 1174);
    setTimeout(() => { try { ctx.close(); } catch (_) {} }, 800);
  } catch (_) {}
  // Backstop for when the screen is off or the app is behind something else.
  try {
    if (document.visibilityState === 'hidden' && window.Notification && Notification.permission === 'granted') {
      navigator.serviceWorker && navigator.serviceWorker.ready.then(reg => {
        reg.showNotification('Rest over', { body: 'Next set.', tag: 'rest-timer', silent: false });
      });
    }
  } catch (_) {}
}

// ---- exercise picker --------------------------------------------------------------------------
/* ---- picking an exercise -------------------------------------------------------------------------
 * The same shape as Food's search, which is the one people already know: a search field, filter
 * chips, then Sections of Rows. It opens on what you are most likely looking for, before you type:
 *
 *   Replace with    the programme's own substitutions (when replacing a line)
 *   Your <movement> machines   your saved machines for the thing being replaced, this gym's first
 *   Your machines   everything you have saved, most recently used first, this gym's first
 *   Recent          library movements you have logged lately
 *   All movements   the library, filterable by muscle
 *
 * A saved machine used to be folded under its library movement and missing from search, so the way
 * to find it again was to save it again. Now it is the first thing on screen and the first result
 * for its name OR its brand (Training.search), and it says when you last used it so two similar ones
 * can be told apart.
 */
function ExercisePicker({ db, update, onPick, onClose, title, basedOn, seed, offer, z }) {
  useBackClose(onClose);
  const t = tdb(db);
  const [q, setQ] = useState(seed || '');
  const [muscle, setMuscle] = useState('');
  const [creating, setCreating] = useState(false);   // true, or a parent id to vary
  const [allMine, setAllMine] = useState(false);
  const parent = basedOn ? Training.byId(basedOn, t.custom) : null;
  const pickGym = currentGym(db);
  const hereIds = pickGym && pickGym.machines ? Object.keys(pickGym.machines).map(k => pickGym.machines[k].use).filter(Boolean) : [];
  const atGym = (id) => hereIds.indexOf(id) !== -1;
  const today = Store.todayISO();
  const ago = (iso) => {
    if (!iso) return 'Not used yet';
    const d = Math.round((new Date(today + 'T00:00:00Z') - new Date(iso + 'T00:00:00Z')) / 86400000);
    return d <= 0 ? 'Used today' : d === 1 ? 'Used yesterday' : d < 14 ? 'Used ' + d + ' days ago' : d < 60 ? 'Used ' + Math.round(d / 7) + ' weeks ago' : 'Used ' + Math.round(d / 30) + ' months ago';
  };
  const muscles = (e) => (e.primary || []).map(m => Training.MUSCLE_LABEL[m]).join(', ');
  const byMuscle = (e) => !muscle || (e.primary || []).indexOf(muscle) !== -1 || (e.secondary || []).indexOf(muscle) !== -1;

  // The library family of the movement being replaced: the movement, its parent, and its siblings.
  const family = parent ? [parent.id, parent.variantOf].concat(Training.variantsOf(parent.variantOf || parent.id, t.custom).map(v => v.id)).filter(Boolean) : [];
  const mineAll = Training.yourExercises(t.custom, t.logs).filter(r => byMuscle(r.ex))
    .sort((a, b) => (atGym(b.ex.id) ? 1 : 0) - (atGym(a.ex.id) ? 1 : 0));
  const mineForThis = parent ? mineAll.filter(r => r.ex.id !== basedOn && family.indexOf(r.ex.variantOf) !== -1) : [];
  const mineRest = mineAll.filter(r => mineForThis.indexOf(r) === -1);
  const recent = Training.recentExercises(t.logs, t.custom, 6).filter(byMuscle);
  const siblings = (basedOn ? Training.variantsOf(basedOn, t.custom) : []).filter(v => !v.custom);

  let found = q ? Training.search(q, t.custom, 200) : Training.search('', t.custom, 400).concat(Training.CARDIO);
  found = found.filter(byMuscle);
  const foundMine = q ? found.filter(e => e.custom) : [];
  const foundLib = q ? found.filter(e => !e.custom) : found;

  const myRow = (r, key) => (
    <Row key={key || r.ex.id} title={r.ex.name} onClick={() => onPick(r.ex.id)} chevron={false}
      sub={[r.ex.brand && norm2(r.ex.name).indexOf(norm2(r.ex.brand)) === -1 ? r.ex.brand : null, ago(r.lastISO)].filter(Boolean).join(' · ')}
      value={atGym(r.ex.id) && pickGym ? <span style={{ color: 'var(--link)', fontWeight: 600 }}>At {pickGym.name}</span> : null} />
  );
  const libRow = (e) => {
    const ways = Training.variantsOf(e.id, t.custom).filter(v => v.id !== e.id && !v.custom);
    return (
      <div key={e.id}>
        <Row title={e.name} onClick={() => onPick(e.id)} chevron={false}
          sub={Training.isCardio(e) ? 'Cardio, not counted in lifting volume' : muscles(e) + (e.equipment ? ' · ' + e.equipment : '')} />
        {q && ways.length > 0 && (
          <div className="flex flex-wrap gap-1 pb-2 -mt-1">
            {ways.map(v => <button key={v.id} type="button" onClick={() => onPick(v.id)} className="ms-chip">{v.variantLabel || v.name}</button>)}
          </div>
        )}
      </div>
    );
  };
  const newRow = (
    <Row icon={<Icon.plus width="24" />} title={q ? 'New: “' + q + '”' : 'New machine or exercise'}
      sub={q ? 'Save it as yours: a brand, a machine at your gym, or a movement we have not got' : 'A brand of machine at your gym, or a movement we have not got'}
      onClick={() => setCreating(true)} />
  );

  return (
    <div role="dialog" aria-modal="true" aria-label={title || 'Pick an exercise'} className="fixed inset-0 z-[80] flex flex-col" style={{ background: 'var(--bg)', zIndex: z || undefined }}>
      <div className="flex items-center gap-2 pl-4 pr-1 shrink-0" style={{ minHeight: 52, background: 'var(--header)', color: 'var(--header-text)', boxShadow: '0 2px 0 0 var(--border)' }}>
        <h2 className="flex-1 min-w-0 truncate text-[17px]" style={{ fontWeight: 600 }}>{title || 'Add an exercise'}</h2>
        <button onClick={onClose} aria-label="Close" className="w-11 h-11 flex items-center justify-center shrink-0"><Icon.close width="24" /></button>
      </div>
      <div className="px-4 pt-3 shrink-0">
        <div className="flex items-center gap-2 pl-3 pr-1 field-focus" style={{ minHeight: 52, margin: 2 }}>
          <span style={{ color: 'var(--muted)' }}><Icon.search width="24" /></span>
          <input autoFocus type="text" enterKeyHint="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search exercises and brands"
            placeholder="Search, or type a brand" className="flex-1 min-w-0 bg-transparent outline-none text-[15px]" style={{ minHeight: 44 }} />
          {q && <button onClick={() => setQ('')} aria-label="Clear the search" className="w-11 h-11 flex items-center justify-center shrink-0" style={{ color: 'var(--muted)' }}><Icon.close width="20" /></button>}
        </div>
        <div className="flex gap-1 overflow-x-auto py-2 -mx-1 px-1" role="group" aria-label="Filter by muscle">
          <button type="button" onClick={() => setMuscle('')} aria-pressed={!muscle} className={'ms-chip' + (!muscle ? ' on' : '')}>All</button>
          {Training.MUSCLES.map(m => (
            <button key={m} type="button" onClick={() => setMuscle(muscle === m ? '' : m)} aria-pressed={muscle === m}
              className={'ms-chip' + (muscle === m ? ' on' : '')}>{Training.MUSCLE_LABEL[m]}</button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-8">
        {!q && parent && (mineForThis.length > 0 || siblings.length > 1) && (
          <Section title="Your machines for this" className="mt-2">
            {mineForThis.map(r => myRow(r))}
            {siblings.length > 1 && (
              <div className="py-2">
                <div className="text-[13px] mb-1" style={{ color: 'var(--muted)' }}>Or another way to do it</div>
                <div className="flex flex-wrap gap-1">
                  {siblings.map(v => (
                    <button key={v.id} type="button" onClick={() => onPick(v.id)} disabled={v.id === basedOn}
                      className={'ms-chip' + (v.id === basedOn ? ' on' : '')}>{v.variantLabel || 'As written'}</button>
                  ))}
                </div>
              </div>
            )}
          </Section>
        )}

        {!q && (offer || []).length > 0 && (() => {
          // The programme's own substitutions beat anything ranked: the author picked them for this
          // line. Ours ("does the same job") are said apart from them, never blended in.
          const rows = (offer || []).map(o => (typeof o === 'string' ? { id: o, kind: 'plan' } : o))
            .map(o => ({ o, ex: Training.byId(o.id, t.custom) })).filter(r => r.ex);
          const written = rows.filter(r => r.o.kind !== 'suggested');
          const worked = rows.filter(r => r.o.kind === 'suggested');
          const row = ({ o, ex }) => (
            <Row key={o.id} title={ex.name} onClick={() => onPick(o.id)} chevron={false}
              sub={muscles(ex) + ' · ' + ex.equipment}
              value={o.kind === 'original' ? <span style={{ color: 'var(--link)', fontWeight: 600 }}>As written</span> : null} />
          );
          return (
            <>
              {written.length > 0 && <Section title="Replace with" className="mt-4">{written.map(row)}</Section>}
              {worked.length > 0 && <Section title={written.length ? 'Or something that does the same job' : 'Does the same job'} className="mt-4">{worked.map(row)}</Section>}
            </>
          );
        })()}

        {!q && mineRest.length > 0 && (
          <Section title="Your machines" className="mt-4"
            right={mineRest.length > 5 ? { label: allMine ? 'Fewer' : 'All ' + mineRest.length, onClick: () => setAllMine(v => !v) } : null}>
            {(allMine ? mineRest : mineRest.slice(0, 5)).map(r => myRow(r))}
          </Section>
        )}

        {!q && recent.length > 0 && (
          <Section title="Recent" className="mt-4">{recent.map(libRow)}</Section>
        )}

        {q && foundMine.length > 0 && (
          <Section title="Yours" className="mt-2">
            {foundMine.map(e => myRow(Training.yourExercises(t.custom, t.logs).filter(r => r.ex.id === e.id)[0] || { ex: e, lastISO: null }))}
          </Section>
        )}

        <Section title={q ? (foundLib.length ? (foundMine.length ? 'From the library' : 'Results') : 'Not it?') : 'All movements'} className="mt-4">
          {q && !foundLib.length && !foundMine.length && (
            <div className="text-[13px] py-3" style={{ color: 'var(--muted)' }}>Nothing called “{q}” yet.</div>
          )}
          {!q && newRow}
          {foundLib.slice(0, q ? 60 : 400).map(libRow)}
          {q && newRow}
        </Section>
      </div>
      {creating && <CustomExercise db={db} update={update} initialName={q}
        basedOn={typeof creating === 'string' ? creating : (basedOn || null)}
        onDone={(id) => { setCreating(false); onPick(id); }} onClose={() => setCreating(false)} />}
    </div>
  );
}

// A user-invented movement still has to say what it trains, or it would sit in the plan
// contributing nothing and quietly making the coverage audit wrong.
/* ---- which machine, for one line, at this gym ----------------------------------------------------
   The fastest path to "exactly this machine": the ones you have already saved that do this job,
   what you use for the same line at your other gyms, the library's own versions of it, or the
   machine in front of you, saved now with its brand and units. See design-plans/41. */
const STATION_BRANDS = ['Hammer Strength', 'Life Fitness', 'Technogym', 'Cybex', 'Matrix', 'Prime', 'Panatta', 'Gym80', 'Hoist', 'Nautilus', 'Atlantis'];
function StationSheet({ db, update, block, line, gym, onPick, onClose }) {
  const t = tdb(db);
  const [adding, setAdding] = useState(false);
  const [searching, setSearching] = useState(false);
  const plan = Training.byId(Training.planMovement(line), t.custom);
  const planId = plan ? plan.id : line.exerciseId;
  const title = Training.lineTitle(block, Object.assign({}, line, { exerciseId: planId, baseExerciseId: null, gymMapped: false }), t.custom);
  // The job's family: the movement, its parent, and every version of either.
  const root = plan ? (plan.variantOf || plan.id) : planId;
  const family = [planId, root].concat(Training.variantsOf(root, t.custom).map(v => v.id));
  const inFamily = (ex) => !!ex && (family.indexOf(ex.id) !== -1 || family.indexOf(ex.variantOf) !== -1
    || family.indexOf(Training.baseOf ? Training.baseOf(ex.id, t.custom) : ex.variantOf) !== -1);
  const mine = Training.yourExercises(t.custom, t.logs).filter(r => r.ex.id !== planId && inFamily(r.ex));
  const key = Training.lineKey(block, line);
  const elsewhere = Training.stationElsewhere(t.gyms, gym && gym.id, key, t.custom).filter(x => !mine.some(r => r.ex.id === x.id));
  const library = family.map(id => Training.byId(id, t.custom)).filter((ex, i, a) => ex && !ex.custom && ex.id !== planId
    && Training.STATION_KIT.indexOf(ex.equipment) !== -1 && a.findIndex(y => y && y.id === ex.id) === i);
  const current = line.gymMapped ? line.exerciseId : null;
  const mark = (id) => id === current ? 'Current choice' : null;
  return (
    <Sheet title="Which machine?" onClose={onClose} z={85}>
      <div className="text-[13px] -mt-2 leading-snug" style={{ color: 'var(--muted)' }}>
        The plan says <span style={{ color: 'var(--text2)', fontWeight: 600 }}>{title}</span>. Pick the one you load{gym ? ' at ' + gym.name : ''}: its own numbers are what you will beat next time.
      </div>
      {mine.length > 0 && (
        <Section title="Yours" className="!mb-0">
          {mine.slice(0, 6).map(r => (
            <Row key={r.ex.id} title={r.ex.name} sub={[r.ex.brand && r.ex.name.toLowerCase().indexOf(r.ex.brand.toLowerCase()) === -1 ? r.ex.brand : null, mark(r.ex.id)].filter(Boolean).join(' · ') || null}
              onClick={() => onPick(r.ex.id)} />
          ))}
        </Section>
      )}
      {elsewhere.length > 0 && (
        <Section title="At your other gyms" className="!mb-0">
          {elsewhere.map(x => {
            const ex = Training.byId(x.id, t.custom);
            return <Row key={x.gym.id + x.id} title={ex.name} sub={'Your ' + title + ' at ' + x.gym.name} onClick={() => onPick(x.id)} />;
          })}
        </Section>
      )}
      <Section title="Add the one in front of you" className="!mb-0">
        <Row title="New machine" sub="Its brand, and how its weight reads, so the numbers are honest" onClick={() => setAdding(true)} />
        {library.length > 0 && library.slice(0, 4).map(ex => (
          <Row key={ex.id} title={ex.name} sub={mark(ex.id) || 'A standard version'} onClick={() => onPick(ex.id)} />
        ))}
        <Row title="Search everything" sub="Any movement or machine you have saved" onClick={() => setSearching(true)} />
      </Section>
      <button type="button" onClick={() => onPick(null)} className="w-full text-[13px] text-center" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
        No particular machine: {plan ? plan.name.toLowerCase() : 'as written'}
      </button>
      {adding && <CustomExercise db={db} update={update} basedOn={planId} brandChips onDone={(id) => { setAdding(false); onPick(id); }} onClose={() => setAdding(false)} />}
      {searching && <ExercisePicker db={db} update={update} title={'Your ' + title} basedOn={planId} z={87}
        onPick={(id) => { setSearching(false); onPick(id); }} onClose={() => setSearching(false)} />}
    </Sheet>
  );
}

function CustomExercise({ db, update, initialName, basedOn, onDone, onClose, brandChips }) {
  const t0 = tdb(db);
  const gym = currentGym(db);
  // What it is LIKE. A variation arrives with this answered; a brand-new movement can answer it now,
  // and either way everything that follows (muscles, kit, pattern, warm-up ramp) starts from the
  // answer instead of from a blank. The fields stay editable: inherited is a starting point.
  const [likeId, setLikeId] = useState(basedOn || null);
  const seed = likeId ? Training.variationOf(likeId, 'x', t0.custom) : null;
  const parent = likeId ? Training.byId(likeId, t0.custom) : null;
  const [name, setName] = useState(initialName || (parent ? parent.name : ''));
  // The maker, offered from the name until the person says otherwise.
  const [brand, setBrand] = useState(() => Training.splitBrand(initialName || '').brand || '');
  const [brandTouched, setBrandTouched] = useState(false);
  const [primary, setPrimary] = useState(seed ? seed.primary : []);
  const [secondary, setSecondary] = useState(seed ? seed.secondary : []);
  const [equipment, setEquipment] = useState(seed ? seed.equipment : 'machine');
  const [load, setLoad] = useState(null);          // what its own display shows, if the person said
  const [likePicker, setLikePicker] = useState(false);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [twin, setTwin] = useState(null);          // an existing movement this looks like a copy of
  function toggle(list, setList, m) { setList(list.indexOf(m) !== -1 ? list.filter(x => x !== m) : list.concat([m])); }
  function chooseLike(id) {
    const sd = Training.variationOf(id, 'x', t0.custom);
    setLikeId(id);
    if (sd) { setPrimary(sd.primary); setSecondary(sd.secondary); setEquipment(sd.equipment); }
    setLikePicker(false);
  }
  function typeName(v) {
    setName(v);
    setTwin(null);
    if (!brandTouched) setBrand(Training.splitBrand(v).brand || '');
  }
  // A guess at what it is like, from the name alone, offered rather than applied: "Hammer Strength
  // incline press" is an incline machine press, and one tap says so.
  const guess = (() => {
    if (likeId || !name.trim()) return null;
    const r = Training.resolveDetail(Training.splitBrand(name).rest || name);
    return r && (r.how === 'exact' || r.how === 'alias' || r.how === 'strong') ? Training.byId(r.id) : null;
  })();
  // A variation opens with its parent's name so you can add to it rather than retype it, which means
  // the one thing that must not happen is saving it unchanged and quietly minting a second exercise
  // with the same name as the first.
  const unchanged = !!parent && norm2(name) === norm2(parent.name);
  function save(skipTwin) {
    if (!name.trim() || !primary.length || unchanged) return;
    const cand = { name: name.trim(), variantOf: likeId || null, brand: brand.trim() || null };
    if (!skipTwin) {
      const dup = Training.findDuplicate(cand, t0.custom);
      if (dup) { setTwin(dup); return; }
    }
    const id = 'cu_' + trainUid();
    trainUpdate(update, (tr) => {
      const made = {
        id: id, name: name.trim(), equipment: equipment,
        // A variation keeps its parent's movement pattern and resistance profile too. Those decide
        // warm-up ramps and which gaps it can fill, and a wide-grip row is still a horizontal pull.
        // One with no parent is worked out from what it trains, rather than assumed to be isolation.
        pattern: seed ? seed.pattern : Training.inferPattern(primary), profile: seed ? seed.profile : 'mid',
        primary: primary, secondary: secondary.filter(m => primary.indexOf(m) === -1),
        custom: true, variantOf: likeId || null,
      };
      if (cand.brand) made.brand = cand.brand;
      if (load) made.load = load;
      tr.custom.push(made);
    });
    onDone(id);
  }
  const kit = equipment === 'machine' || equipment === 'cable' || equipment === 'smith';
  const loadSpec = Training.loadSpecFor('x', { prefs: t0.prefs, custom: [{ id: 'x', equipment: equipment, load: load }] });
  return (
    <Sheet title={parent && basedOn ? 'Variation' : 'New exercise'} onClose={onClose} z={86}>
      {parent && basedOn && (
        <div className="text-[13px]" style={{ color: 'var(--muted)' }}>
          Based on {parent.name}, so it already knows what it trains. Change anything that is not true of yours.
        </div>
      )}
      <Field label="Name"><TextInput value={name} onChange={e => typeName(e.target.value)} placeholder="What do you call it?" /></Field>
      <Field label="Brand" hint="If the machine has a maker, so the same one is not saved twice.">
        <TextInput value={brand} onChange={e => { setBrand(e.target.value); setBrandTouched(true); setTwin(null); }} placeholder="Hammer Strength, Hoist, Prime…" />
        {/* Standing in front of it, the maker is on the frame: one tap rather than typing it. */}
        {brandChips && (
          <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label="Common makers">
            {STATION_BRANDS.map(b => (
              <button key={b} type="button" onClick={() => { setBrand(b); setBrandTouched(true); setTwin(null); }}
                aria-pressed={brand === b} className={'ms-chip' + (brand === b ? ' on' : '')}>{b}</button>
            ))}
          </div>
        )}
      </Field>
      {guess && (
        <Row title={'Looks like ' + guess.name} sub="Take its muscles, kit and warm-up from it" onClick={() => chooseLike(guess.id)} />
      )}
      {!basedOn && (
        <Row title="What is it most like?" sub={parent ? parent.name : 'Optional. Pick a movement and it inherits what that trains'}
          onClick={() => setLikePicker(true)} />
      )}
      <Field label="Equipment">
        <Seg value={equipment} onChange={setEquipment} options={[{ v: 'barbell', l: 'Barbell' }, { v: 'dumbbell', l: 'Dumbbell' }, { v: 'machine', l: 'Machine' }, { v: 'cable', l: 'Cable' }, { v: 'bodyweight', l: 'Bodyweight' }]} />
      </Field>
      {kit && (
        <Row title="Machine units" sub={load ? Training.specLabel(loadSpec) : 'Follows your settings. Tap if it reads in pounds, pins or plates.'}
          onClick={() => setUnitsOpen(true)} />
      )}
      <Field label="Muscles it mainly works" hint="Pick at least one, or it cannot count toward your weekly volume.">
        <div className="flex gap-1 flex-wrap">
          {Training.MUSCLES.map(m => (
            <button key={m} onClick={() => toggle(primary, setPrimary, m)} className={'ms-chip' + (primary.indexOf(m) !== -1 ? ' on' : '')}
              aria-pressed={primary.indexOf(m) !== -1}>
              {Training.MUSCLE_LABEL[m]}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Muscles that assist" hint="These count as half a set each, the way a coach would count them.">
        <div className="flex gap-1 flex-wrap">
          {Training.MUSCLES.filter(m => primary.indexOf(m) === -1).map(m => (
            <button key={m} onClick={() => toggle(secondary, setSecondary, m)} className={'ms-chip' + (secondary.indexOf(m) !== -1 ? ' on' : '')}
              aria-pressed={secondary.indexOf(m) !== -1}>
              {Training.MUSCLE_LABEL[m]}
            </button>
          ))}
        </div>
      </Field>
      {twin && (
        <SheetBox className="p-3">
          <div className="text-[13px]" style={{ color: 'var(--text2)' }}>
            You already have <strong>{twin.name}</strong>. Use that one, so its history stays in one place?
          </div>
          <div className="flex gap-2 mt-3">
            <Btn className="flex-1" onClick={() => onDone(twin.id)}>Use it</Btn>
            <Btn kind="ghost" className="flex-1" onClick={() => save(true)}>Save as new</Btn>
          </div>
        </SheetBox>
      )}
      <div className="flex gap-2">
        <Btn kind="ghost" className="flex-1" onClick={onClose}>Cancel</Btn>
        <Btn className="flex-1" onClick={() => save(false)} disabled={!name.trim() || !primary.length || unchanged}>
          {unchanged ? 'Name it' : 'Save'}
        </Btn>
      </div>
      {likePicker && <ExercisePicker db={db} update={update} z={96} title="What is it most like?" onPick={chooseLike} onClose={() => setLikePicker(false)} />}
      {unitsOpen && (
        <MachineUnitsSheet z={96} name={name.trim() || 'This machine'} spec={loadSpec} where={null} guess={null}
          onSave={(spec) => setLoad({ unit: spec.unit, step: spec.step, perSide: !!spec.perSide })}
          onConvert={() => {}} onClose={() => setUnitsOpen(false)} />
      )}
    </Sheet>
  );
}

/* ---- the mesocycle grid, per `Build a block v3.dc.html` -----------------------------------------
   Weeks down, sessions across, each cell its own set count shaded by how hard that week is. It is
   the climb, drawn, and the climb is the entire argument for a block over a list of workouts.

   Shared by every screen that talks about a whole block - building one, reviewing the one you just
   finished, running it again, looking at somebody else's - because "what is a block" should be the
   same picture everywhere. Before this, four screens each described a block a different way, in
   sentences, and none of them showed the shape.

   `weeks` is [{week, deload, sessions:[{name, sets}]}]; `readBlock` below builds it from a block. */