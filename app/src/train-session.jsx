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

// What comes after this one, for the send-off: the next session in the week, else the first of the next.
function nextSession(block, session, logs, dateISO) {
  if (!block || !session) return null;
  const did = {};
  logs.forEach(l => { if (l.sessionId && !Training.isDraft(l)) did[l.sessionId] = 1; });
  const week = session.week || 1;
  const left = (block.sessions || []).filter(s => !did[s.id] && (s.week || 1) >= week)
    .sort((a, b) => (a.week || 1) - (b.week || 1) || a.dayOfWeek - b.dayOfWeek)[0];
  if (!left) return null;
  const dow = left.dayOfWeek, today = (new Date(dateISO + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const when = !(dow >= 0 && dow <= 6) ? null : (left.week || 1) === week && dow === today + 1 ? 'tomorrow' : (left.week || 1) === week && dow <= today ? null : 'on ' + WEEKDAYS_FULL[dow];
  return { name: left.name.split(' - ')[0], when: when };
}

function SessionPlayer({ db, update, showToast, sessionId, blockId, freeform, openLogId, onExit, onFinish, onFocusMode, gym, short, lift }) {
  const t = tdb(db);
  // How long to rest after a set: your own standard when you have set one in Train settings, and
  // otherwise what the plan wrote on the line.
  // The rest you set on a lift's own page beats both; nought there means no clock for that lift.
  const restFor = (tg, exId) => {
    const own = exId && (t.prefs.liftRest || {})[exId];
    return own != null ? +own : +t.prefs.restSec > 0 ? +t.prefs.restSec : ((tg && tg.restSec) || 120);
  };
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
    || t.logs.filter(l => mine(l) && liveLog(l, today))[0]
    // Opened another day, changed, and never lifted: that plan, with its changes, is today's session.
    || (sessionId ? t.logs.filter(l => mine(l) && Training.isDraft(l))[0] : null);
  const [logId] = useState(() => (existing ? existing.id : trainUid()));
  // The day the WORK happened, which is only today for a session being run now. Editing Tuesday's
  // session on Friday must not move Tuesday's sets to Friday: every write, every record check and
  // the sign-off all read this rather than the clock.
  // Settled once, on opening: a session does not turn into another day's while you are standing in it.
  const [draft0] = useState(() => !opened && Training.isDraft(existing));
  const [dateISO] = useState(() => (existing && !draft0 ? (existing.dateISO || today) : today));
  // Editing a session that is over, as opposed to running one. A session that started last night and
  // is still going is on yesterday's date and is emphatically not being edited after the fact, so it
  // is the log being FINISHED that decides this rather than the date on it.
  const [past] = useState(() => dateISO !== today && !liveLog(existing, today));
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
        const rows = prevDay ? Training.workOn(t.logs, sx.exerciseId, prevDay.dateISO, existing.id) : [];
        // Prefer the same LINE of that session where the log carries item ids; fall back to the
        // movement for logs written before they existed.
        const byItem = rows.filter(r => r.itemId && sx.itemId && r.itemId === sx.itemId
          && r.done && (!r.type || r.type === 'work'));
        lastFor[key] = byItem.length ? byItem
          : rows.filter(r => r.exerciseId === sx.exerciseId && r.done && (!r.type || r.type === 'work'));
      });
      const order = [], byKey = {};
      Training.oneRowEach(existing.sets).forEach(s => {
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
      return order.map(key => {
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
        };
      });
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
  // Back where you were: the first lift with work left. Correcting a finished session starts at the top.
  const [focus, setFocus] = useState(() => {
    const at = lift == null ? -1 : items.findIndex(it => it.id === lift || it.itemId === lift || it.exerciseId === lift);
    return at >= 0 ? at : past ? 0 : Math.max(0, items.findIndex(it => it.sets.some(s => !s.done && isWorkRow(s))));
  });
  const [sel, setSel] = useState(null);          // { k, si }: a set tapped by hand, over the one that is next
  const [undos, setUndos] = useState([]);        // what the page was before each change, newest last
  const [noWeight, setNoWeight] = useState({});  // lifts you have said use no weight
  const [sheet, setSheet] = useState(null);      // 'weight' | 'about' | 'more' | 'cant' | 'all'
  const [reps, setReps] = useState(null);        // the reps on the line, once you have moved them
  const [draft, setDraft] = useState(null);      // the weight on a set being corrected, before it is kept
  const [strip, setStrip] = useState(false);     // the long row of reps
  const [ago, setAgo] = useState(0);             // how many times ago the pencil column is showing
  const [asking, setAsking] = useState({});      // lifts that just ended, waiting on "any more reps in you?"
  const [warmed, setWarmed] = useState(() => (existing && existing.warmed) || {});   // easy ones done, by lift
  const [nextSwap, setNextSwap] = useState({});  // swaps chosen on the finish page, from next week
  const [noSetup, setNoSetup] = useState({});    // notes that are just notes
  const lastTap = useRef(0), swipe = useRef(null);
  const [shortOpen, setShortOpen] = useState(!!short);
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
  const [help, setHelp] = useState(null);          // which "?" explainer is open
  const [pastFor, setPastFor] = useState(null);    // exercise id whose history sheet is open
  // The rest clock. Held in component state because it ticks, and mirrored into the store because
  // the player gets unmounted by things that are none of its business - a tab switch, a reload, an
  // update landing - and a countdown you cannot see is not a countdown. Only picked back up if it
  // belongs to THIS session and has not already run out.
  const [rest, setRestState] = useState(() => {
    const saved = t.restRun;
    if (!saved || saved.logId !== logId || !(saved.endsAt > Date.now())) return null;
    return { endsAt: saved.endsAt, seconds: saved.seconds, from: saved.from || null, goIi: saved.goIi == null ? null : saved.goIi, said: saved.said || null, tone: saved.tone || null, alerted: false };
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
          if (val) tr.restRun = { endsAt: val.endsAt, seconds: val.seconds, from: val.from || null, goIi: val.goIi == null ? null : val.goIi, said: val.said || null, tone: val.tone || null, logId: logId };
          else delete tr.restRun;
        });
      }
      return val;
    });
  }
  const [tick, setTick] = useState(0);
  const [notes, setNotes] = useState(existing ? existing.notes || '' : '');
  const [exNotes, setExNotes] = useState(() => (existing && existing.exerciseNotes) || {});
  const [notesOpen, setNotesOpen] = useState(false);        // the session notes field, off the header
  const [targetFor, setTargetFor] = useState(null); // index of the movement whose prescription is open
  const [signOff, setSignOff] = useState(null);    // the buddy's send-off, once the session is saved
  const [startedAt] = useState(() => {
    // Picked up again on another day, the clock starts from now, not from the night it was left.
    const at = existing && !draft0 && existing.startedAt ? Date.parse(existing.startedAt) : NaN;
    return at > 0 && (past || Training.sessionOpen(existing, today, Date.now()) && Date.now() - at < 6 * 3600000) ? at : Date.now();
  });
  // Anything in today's plan that the gym you are standing in has not got. Computed once, on open,
  // because it is a question about the room you walked into rather than about the plan.
  const [unavailable, setUnavailable] = useState(() => (existing ? [] : missingHere(items, gym, t.custom)));
  // How the night went, from the sleep and recovery the app already syncs. Only offered on a fresh
  // session: coming back to one you started half an hour ago and being asked about your sleep would
  // be daft.
  const [readiness] = useState(() => {
    if (existing || !session) return null;
    try { const r = readinessFor(db, today); return r != null && isFinite(r) ? Math.round(r) : null; } catch (_) { return null; }
  });
  const [adjust, setAdjust] = useState(() => {
    if (existing || !session) return null;
    try {
      const r = readinessFor(db, today);
      if (r == null || !isFinite(r)) return null;   // nothing synced is not a bad night
      const a = Training.readinessAdjust(session, Math.round(r), { custom: t.custom });
      return a.action === 'none' ? null : a;
    } catch (_) { return null; }
  });
  useBackClose(onExit);
  // The best there is on the lift you are on, before today.
  const bestPast = useMemo(() => (items[focus] ? Training.bestBefore(t.logs, items[focus].exerciseId, dateISO, logId) : null), [t.logs, items[focus] && items[focus].exerciseId, dateISO]);
  // A new best has the stage to itself for a few seconds.
  const [party, setParty] = useState(null);
  useEffect(() => {
    if (!party) return;
    const h = setTimeout(() => setParty(null), 6000);
    return () => clearTimeout(h);
  }, [party]);
  const dnd = useDragList({
    ids: items.map(it => it._k),
    unitOf: (id) => (items.filter(x => x._k === id)[0] || {}).superset || null,
    onDrop: (id, to) => {
      const it = items.filter(x => x._k === id)[0], mine = items.filter(x => x === it || (it.superset && x.superset === it.superset)).map(x => x._k);
      const keys = items.map(x => x._k).filter(k => mine.indexOf(k) < 0);
      keys.splice(to, 0, ...mine);
      keep('order'); applyOrder(keys);
    },
  });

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
    // Long over by the time the app is looked at again: there is nothing left to announce.
    if (Date.now() - rest.endsAt > 90000) { setRest(null); return; }
    setRest(r => (r ? Object.assign({}, r, { alerted: true }) : r));
    restAlert(t.prefs);
  }, [restLeft, rest]);
  // GO stays up for ten seconds, long enough to look down and see it.
  useEffect(() => {
    if (!rest || !rest.alerted) return;
    const h = setTimeout(() => setRest(null), 10000);
    return () => clearTimeout(h);
  }, [rest && rest.alerted, rest && rest.endsAt]);

  const warmedRef = useRef(warmed);
  // The set you are on is never under the button: a long lift scrolls itself to it, a new page starts at its top.
  const pageRef = useRef(null);
  useEffect(() => {
    const page = pageRef.current;
    if (!page || page.scrollHeight <= window.innerHeight) return;
    const show = (el) => { if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (_) {} } };
    // A lift you have just added came with our guess at its sets, so the count is in view to change.
    const it = items[focus];
    if (it && /^add_/.test(it.id || '') && !it.sets.some(s => s.done)) show(page.querySelector('.lb-sets'));
    show(page.querySelector('[data-line="now"]'));
  }, [focus, items, sel]);
  // Once the stage has scrolled away, the clock takes the session's name's place at the top.
  const [away, setAway] = useState(false);
  useEffect(() => {
    const on = () => setAway((window.scrollY || 0) > 56);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  // Every set this page has held, and whether it was ticked: what has gone from it since was taken out here.
  const held = useRef(null);
  if (!held.current) { held.current = {}; ((existing && existing.sets) || []).forEach(s => { if (s.id) held.current[s.id] = !!s.done; }); }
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
    const now = new Date().toISOString(), here = {}, left = {};
    flat.forEach(s => { if (s.id) here[s.id] = 1; });
    Object.keys(held.current).forEach(id => { if (!here[id]) left[id] = held.current[id]; });
    flat.forEach(s => { if (s.id) held.current[s.id] = s.done; });
    trainUpdate(update, (tr) => {
      const i = tr.logs.findIndex(l => l.id === logId);
      const gone = Object.assign({}, i >= 0 && tr.logs[i].gone);
      Object.keys(left).forEach(id => { if (!gone[id] || gone[id][1] === 2) gone[id] = [now, left[id] ? 1 : 0]; });
      Object.keys(gone).forEach(id => { if (here[id] && gone[id][1] !== 2) gone[id] = [now, 2]; });
      const row = {
        id: logId, dateISO: dateISO,
        blockId: blockId || (existing && existing.blockId) || null,
        sessionId: sessionId || (existing && existing.sessionId) || null,
        name: (session && session.name) || (existing && existing.name) || 'Empty session',
        startedAt: (i >= 0 && !draft0 && tr.logs[i].startedAt) || new Date(startedAt).toISOString(),
        notes: nextNotes == null ? notes : nextNotes,
        exerciseNotes: nextExNotes || exNotes,
        itemTargets: itemTargets, warmed: warmedRef.current,
        sets: flat,
      };
      if (!past) row.touchedAt = now;
      if (Object.keys(gone).length) row.gone = gone;
      if (i >= 0) tr.logs[i] = Object.assign({}, tr.logs[i], row); else tr.logs.push(row);
    });
  }
  function mutate(fn) {
    setItems(prev => {
      // Everything already known about a line survives every edit: a row is copied and given its own
      // sets, not rebuilt from a list of named fields. It was a list, and four fields missing from it
      // (the kit question, the author's name for the line, this gym's machine) went on the first tap.
      const next = prev.map(it => Object.assign({}, it, { sets: it.sets.map(s => Object.assign({ id: 's' + trainUid() }, s)) }));
      fn(next);
      withKeys(next);
      persist(next);
      return next;
    });
  }
  // The line under your thumb goes back to what it was: nothing half-changed follows you about.
  function clean() { setSel(null); setReps(null); setDraft(null); setStrip(false); }
  // Turning to another lift changes the page you are looking at and nothing else.
  function goTo(ii) { if (ii !== focus) setAgo(0); setFocus(ii); clean(); setSheet(null); }
  const isOpen = (it) => it.sets.some(s => !s.done && isWorkRow(s));
  // Back to the first lift with work left, so going ahead never loses the one you left behind.
  const firstOpen = (list) => list.findIndex(isOpen);
  /* EVERY CHANGE CAN BE TAKEN BACK, newest first: the page as it was, and which lift you were on.
     `mutate` never edits a row in place, so the list it was is still what it was. */
  function keep(label) { setUndos(u => u.concat({ items: items, focus: focus, label: label }).slice(-40)); }
  function undoLast() {
    const u = undos[undos.length - 1];
    if (!u) return;
    // A set keeps its name through an undo, or two devices would each hold one of them.
    const ids = {};
    items.forEach(it => it.sets.forEach((s, i) => { ids[it._k + ':' + i] = s.id; }));
    const back = u.items.map(it => Object.assign({}, it, { sets: it.sets.map((s, i) => (s.id ? s : Object.assign({}, s, { id: ids[it._k + ':' + i] || s.id }))) }));
    mutate(n => { n.splice(0, n.length, ...back); });
    setUndos(undos.slice(0, -1));
    setFocus(Math.min(u.focus, Math.max(0, back.length - 1))); clean(); setSheet(null); setAsking({});
    if (u.label === 'set') { setRest(null); setParty(null); }
    if (u.warm) saveWarm(u.warm);
  }
  function saveWarm(next) { warmedRef.current = next; setWarmed(next); }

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
      const row = n[ii].sets[si], was = +row.weightKg || 0;
      row[key] = value;
      if (key === 'weightKg') {
        // Sets planned at the same weight move with it: changing set one and finding set two still at
        // the old number is the app arguing with what you just did.
        if (was) n[ii].sets.forEach((x, k) => { if (k > si && !x.done && !x.backOff && (x.type || 'work') === 'work' && +x.weightKg === was) x.weightKg = value; });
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
    showToast && showToast(clean ? 'Set-up saved.' : 'Set-up cleared.');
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
  }
  function cycleType(ii, si) {
    mutate(n => {
      const cur = n[ii].sets[si].type || 'work';
      const i = SET_TYPES.findIndex(x => x.v === cur);
      n[ii].sets[si].type = SET_TYPES[(i + 1) % SET_TYPES.length].v;
    });
  }

  /* ---- the set you are on ---------------------------------------------------------------------
     Worked out, never stored, so nothing can leave the screen pointing at a set that has gone: the
     first warm-up before any work is in, then the first set still to do, then an optional one. A tap
     on a slot overrides it until that set is logged. */
  const it0 = items[focus] || null;
  const si0 = (() => {
    if (!it0) return -1;
    if (sel && sel.k === it0._k && it0.sets[sel.si]) return sel.si;
    const started = it0.sets.some(s => s.done && (s.type || 'work') !== 'warmup');
    const warm = started ? -1 : it0.sets.findIndex(s => s.type === 'warmup' && !s.done);
    if (warm >= 0) return warm;
    const work = it0.sets.findIndex(s => !s.done && isWorkRow(s));
    return work >= 0 ? work : it0.sets.findIndex(s => !s.done && s.optional);
  })();
  const row0 = si0 >= 0 ? it0.sets[si0] : null;
  const tgt0 = it0 ? it0.target : null;

  /* The weight a set opens at. What is on the row if anything is, and otherwise what you are really
     about to lift: the weight from this set last time, unless today's sets have already moved off it.
     Last time's own drops are kept (75, then 68), because that is how that person trains the lift. */
  function shownKg(it, si) {
    const s = it.sets[si];
    if (!s) return 0;
    if (s.done || +s.weightKg) return +s.weightKg || 0;
    if (s.type === 'warmup') return 0;
    const own = s.lastTime ? +s.lastTime.weightKg || 0 : null;
    const before = it.sets.slice(0, si).filter(x => x.done && (x.type || 'work') === 'work' && !x.backOff);
    const prev = before[before.length - 1];
    if (!prev) return own || 0;
    const was = prev.lastTime ? +prev.lastTime.weightKg || 0 : null;
    return own == null || was == null || was === own ? +prev.weightKg || 0 : own;
  }
  // Reps the plan wants left on this set: 0 is all out, null is a plan that does not say.
  function planLeft(it, si) {
    const s = it.sets[si], tg = it.target;
    if (!s || s.type === 'warmup') return null;
    if (s.type === 'failure' || s.type === 'drop') return 0;
    if (s.targetRir != null) return +s.targetRir;
    if (!tg || tg.rir == null) return null;
    const work = it.sets.filter(x => (x.type || 'work') !== 'warmup' && !x.optional);
    return style.toFailure && work.indexOf(s) >= work.length - 1 && tg.rirLast != null ? +tg.rirLast : +tg.rir;
  }
  // The rest of a superset still to do in this round: whoever comes after with fewer sets in.
  function mateDue(list, ii) {
    const g = list[ii].superset;
    if (!g) return -1;
    const count = it => it.sets.filter(s => s.done && isWorkRow(s)).length;
    const mine = count(list[ii]);
    for (let i = ii + 1; i < list.length; i++) {
      if (list[i].superset === g && count(list[i]) < mine && list[i].sets.some(s => !s.done && isWorkRow(s))) return i;
    }
    return -1;
  }

  /* WRITING A SET IN. One write: the weight and the reps on the line, and whether it is a record, all
     worked out before `mutate`, because React runs that updater later and anything read back straight
     after is the old value. */
  function logSet(reps, kgNew) {
    const ii = focus, si = si0;
    if (!row0) return;
    const kg = kgNew != null ? kgNew : shownKg(it0, si), wasDone = !!row0.done, type = row0.type || 'work';
    const body = isBodyweightLift(it0.exerciseId, t.custom), bwKg = body ? bodyWeightOn(db, dateISO) : 0;
    const ex = Training.byId(it0.exerciseId, t.custom), spec = specOf(it0.exerciseId);
    let hit = null, was = null;
    if (type === 'work' && reps > 0 && (kg > 0 || bwKg > 0)) {
      const best = Training.bestBefore(t.logs, it0.exerciseId, dateISO, logId);
      Training.foldSessionSets(best, it0.sets.filter((prev, pi) => pi < si && prev.done && (prev.type || 'work') === 'work'));
      hit = Training.prKind(kg, reps, best, bwKg);
      was = best;
    }
    const next = Object.assign({}, row0, { weightKg: kg, reps: reps, done: true });
    if (bwKg > 0) next.bwKg = bwKg;
    if (hit) next.pr = hit.label || 'New best'; else delete next.pr;
    // The next set of the same lift, moved only when this one fell outside the range.
    const follows = it0.sets.findIndex((x, k) => k > si && !x.done && isWorkRow(x));
    const fit = wasDone || type !== 'work' || body || follows < 0 || it0.sets[follows].backOff || (it0.sets[follows].type || 'work') !== 'work' ? null
      : Training.nextSetWeight(kg, reps, it0.target, ex, spec, usedKg(it0));
    const planned = fit ? shownKg(Object.assign({}, it0, { sets: it0.sets.map((s, k) => (k === si ? next : s)) }), follows) : 0;
    const moved = !!fit && fit.kg !== kg && (fit.why === 'down' ? planned > fit.kg + 0.01 : fit.why === 'up' && planned < fit.kg - 0.01);
    const change = (row, made) => {
      const was = +row.sets[si].weightKg || 0;
      row.sets[si] = made;
      if (moved) row.sets[follows].weightKg = fit.kg;
      // Putting a weight right takes the sets still planned at the old one with it.
      else if (wasDone && was && was !== kg) row.sets.forEach((x, k) => { if (k > si && !x.done && !x.backOff && (x.type || 'work') === 'work' && +x.weightKg === was) x.weightKg = kg; });
      if (type === 'work' && !next.backOff) syncBackOff(row);
    };
    const after = items.map((x, i) => {
      if (i !== ii) return x;
      const row = Object.assign({}, x, { sets: x.sets.map(s => Object.assign({}, s)) });
      change(row, next);
      return row;
    });
    keep('set');
    mutate(n => { change(n[ii], Object.assign({}, next, { id: n[ii].sets[si].id })); });
    clean(); setAgo(0);
    if (kg > 0 && !t.prefs.sawWarmupHint) trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { sawWarmupHint: true }); });
    if (wasDone) return;   // putting a set right is not a new set: no rest, no fanfare

    // Two buzzes for a lift finished, one for a set: through a pocket they should not feel the same.
    const optional = after[ii].sets.some(s => !s.done && s.optional);
    const liftOver = !isOpen(after[ii]);
    try { if (navigator.vibrate) navigator.vibrate(hit ? [30, 50, 30, 50, 90] : liftOver ? [14, 60, 22] : 15); } catch (_) {}
    if (hit) prFanfare(t.prefs);
    setParty(hit && !past ? { set: num(kg, it0.exerciseId) + ' × ' + reps,
      why: hit.kind === 'weight' ? hit.label + (was.weightKg > 0 ? '. It was ' + num(was.weightKg, it0.exerciseId) + '.' : '.')
        : hit.kind === 'reps' ? 'Most reps at that weight. It was ' + (was.repsAt[Training.round(kg, 2)] || was.repsAtBest) + '.' : 'Your strongest set yet on this.' } : null);

    // Where you go. Round a superset first; then the same lift; then the first one with work left.
    const mate = mateDue(after, ii);
    const ask = liftOver && !optional && !past && type === 'work' && planLeft(it0, si) > 0 && mate < 0;
    let to = ii;
    if (mate >= 0) to = mate;
    else if (it0.superset && after.some(x => x.superset === it0.superset && isOpen(x))) to = after.findIndex(x => x.superset === it0.superset && isOpen(x));
    else if (liftOver && !optional) to = firstOpen(after);
    // One question before the page turns, about the lift it is about.
    if (ask) setAsking(m => Object.assign({}, m, { [it0._k]: true }));
    if (to >= 0 && to !== ii && !ask) setFocus(to);

    const lo = (it0.target && +it0.target.repLow) || 8, hi = (it0.target && +it0.target.repHigh) || Math.max(lo, 12);
    const c = vsLastTime(next, String), up = setState(next, lo) === 'up';
    const tone = moved && fit.why === 'down' ? 'short' : hit || up ? 'up' : null;
    const said = type === 'warmup' ? 'Nice and loose.'
      : moved ? (fit.why === 'down' ? 'Short of ' + lo : 'Past ' + hi) + ', so ' + wStr(fit.kg, it0.exerciseId) + ' next.'
      : hit ? 'New best!' : up ? 'Beats last time!' : c && c.tone === 'level' ? 'Level with last time.' : lbMany(reps, 'rep') + ', in the book.';
    // A drop set and the next leg of a superset are defined by NOT resting into them.
    const follow = after[ii].sets[si + 1];
    const none = mate >= 0 || (follow && follow.type === 'drop' && !follow.done) || (to < 0 && !optional && !ask);
    startRest(type === 'warmup' ? Math.min(45, restFor(it0.target, it0.exerciseId)) : restFor(it0.target, it0.exerciseId), to >= 0 ? to : ii, after, said, tone, none);
  }
  function startRest(secs, goIi, list, said, tone, none) {
    if (!t.prefs.restTimer || none || past || !(secs > 0)) { setRest(null); return; }
    setRest({ endsAt: Date.now() + secs * 1000, seconds: secs, alerted: false, goIi: goIi, from: titleOf(list[goIi]), said: said, tone: tone });
  }
  // An easy one before the first set. A tick and a short breather: it is not work, so it is not logged.
  function warmStep(all) {
    const key = it0.id || it0._k, n = all ? 9 : (warmed[key] || 0) + 1;
    setUndos(u => u.concat({ items: items, focus: focus, label: 'set', warm: warmed }).slice(-40));
    saveWarm(Object.assign({}, warmed, { [key]: n })); persist();
    if (!all) startRest(Math.min(45, restFor(it0.target, it0.exerciseId)), focus, items, 'Nice and loose.', null, false);
    clean();
  }
  // Weights this machine has shown before, so the next one up can be one of them.
  function usedKg(it) {
    const out = {};
    t.logs.forEach(l => (l.sets || []).forEach(s => { if (s.exerciseId === it.exerciseId && s.done && +s.weightKg > 0) out[+s.weightKg] = 1; }));
    return Object.keys(out).map(Number);
  }
  // What is left, as lines the engine can fit into the minutes you have.
  const leftLines = () => items.map(it => ({ key: it._k, exerciseId: it.exerciseId, rest: restFor(it.target, it.exerciseId), superset: it.superset || null,
    sets: it.sets.filter(s => !s.done && isWorkRow(s)).length, started: it.sets.some(s => s.done) })).filter(l => l.sets > 0);
  function applyFit(fit) {
    keep('cut');
    const by = k => fit.lines.filter(l => l.key === k)[0];
    const gone = fit.ops.filter(o => o.type === 'drop').map(o => o.key);
    const next = items.filter(it => gone.indexOf(it._k) < 0).map(it => {
      const l = by(it._k);
      if (!l) return it;
      let left = l.sets;
      return Object.assign({}, it, { superset: l.superset, sets: it.sets.filter(s => s.done || s.type === 'warmup' || (!s.optional && left-- > 0)) });
    });
    mutate(n => { n.splice(0, n.length, ...next); });
    const i = next.findIndex(it => it.sets.some(s => !s.done && isWorkRow(s)));
    setFocus(Math.max(0, i)); clean(); setSheet(null);
    showToast && showToast('Session cut to about ' + fit.after + ' min.');
  }
  function untick(ii, si) {
    keep('set');
    mutate(n => { n[ii].sets[si].done = false; delete n[ii].sets[si].pr; });
    clean();
  }
  // "Any more reps in you?" goes on the lift's last set, where next time's weight reads it. Then the page turns.
  function answer(it, left) {
    const i = items.findIndex(x => x._k === it._k);
    setAsking(m => Object.assign({}, m, { [it._k]: false }));
    if (left != null && i >= 0) {
      const k = items[i].sets.map((s, si) => (s.done && isWorkRow(s) ? si : -1)).filter(x => x >= 0).pop();
      if (k != null) mutate(n => { n[i].sets[k].rir = left; });
    }
    const to = firstOpen(items);
    if (!signOff && to >= 0) goTo(to);
  }
  // Someone is on it. It goes behind everything still to do, with its partner if it has one.
  function comeBack(ii) {
    keep('order');
    const g = items[ii].superset, mine = items.filter((x, i) => i === ii || (g && x.superset === g)), rest2 = items.filter(x => mine.indexOf(x) < 0);
    const list = rest2.concat(mine);
    mutate(n => { const by = {}; n.forEach(x => { by[x._k] = x; }); n.splice(0, n.length, ...list.map(x => by[x._k])); });
    setFocus(Math.max(0, firstOpen(list))); clean(); setSheet(null); setAgo(0);
  }
  // Out of today, never out of the plan. What you have already logged on it stays; Undo puts it back.
  function skipLift(ii) {
    const it = items[ii], done = it.sets.filter(s => s.done);
    keep('skip');
    if (done.length) mutate(n => { n[ii].sets = n[ii].sets.filter(s => s.done); });
    else mutate(n => { n.splice(ii, 1); Training.dropBrokenGroups(n, 'superset'); });
    const rest2 = done.length ? items.map((x, i) => (i === ii ? Object.assign({}, x, { sets: done }) : x)) : items.filter((x, i) => i !== ii);
    const at = firstOpen(rest2);
    setFocus(at >= 0 ? at : Math.max(0, Math.min(ii, rest2.length - 1)));
    clean(); setSheet(null); setAgo(0);
    showToast && showToast((done.length ? 'The rest of ' : '') + titleOf(it) + ' skipped this session.');
  }

  function addSet(ii) {
    keep('sets');
    mutate(n => {
      const list = n[ii].sets;
      const last = list.filter(s => (s.type || 'work') === 'work').slice(-1)[0] || list[list.length - 1];
      // A copy of the last set in everything but who it is: sharing its id would make the merge think
      // the two were one set.
      list.push(Object.assign({}, last || { type: 'work' }, { id: 's' + trainUid(), done: false, reps: null, type: 'work', setIndex: list.length }));
    });
  }
  function removeSet(ii, si) { keep('sets'); clean(); mutate(n => { n[ii].sets.splice(si, 1); }); }
  function addWarmups(ii) {
    keep('sets');
    mutate(n => {
      const it = n[ii];
      const work = it.sets.filter(s => (s.type || 'work') === 'work')[0];
      const ups = Training.warmupSets((work && work.weightKg) || 0, Training.byId(it.exerciseId, t.custom), { count: it.warmups, spec: specOf(it.exerciseId) });
      const rows = ups.map((u, i) => ({ setIndex: i, exerciseId: it.exerciseId, type: 'warmup', weightKg: u.weightKg, reps: null, targetReps: String(u.reps), rir: null, done: false, lastTime: null }));
      it.sets = rows.concat(it.sets.filter(s => (s.type || 'work') !== 'warmup'));
    });
  }
  function addExercise(exId) {
    setPicking(false); keep('lift'); clean();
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
    keep('lift'); clean();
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
    keep('swap'); clean();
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
  /* One way in for every change of lift, wherever the answer came from (the plan's own options, a
     saved machine, a photo, a search), sent to the rule that fits it. A machine that does this line's
     job is that line's machine at this gym, and is not asked about again. */
  function changeTo(ii, exId) {
    const row = items[ii];
    if (!row || !exId || exId === row.exerciseId) return;
    const fresh = !(row.sets || []).some(x => x.done), plan = Training.planMovement(row), ex = Training.byId(exId, t.custom);
    if (fresh && row.slot) { pickSlot(ii, exId, false); return; }
    if (fresh && row.choice && row.choice.options.indexOf(exId) >= 0) { pickChoice(ii, exId); return; }
    if (fresh && !past && block && row.gymMapped && exId === plan) { pickStation(ii, null); return; }
    const root = (Training.byId(plan, t.custom) || {}).variantOf || plan;
    if (fresh && !past && block && ex && ex.custom && [plan, root].concat(Training.variantsOf(root, t.custom).map(v => v.id)).indexOf(ex.variantOf) >= 0) { pickStation(ii, exId); return; }
    swapExercise(ii, exId);
  }
  function swapExercise(ii, exId) {
    const wasId = items[ii] && items[ii].exerciseId;
    keep('swap'); clean(); setSheet(null); setAgo(0);
    // Part-way through, the sets you did stay where you did them and the new lift takes what is left.
    const did = items[ii] ? items[ii].sets.filter(s => s.done && isWorkRow(s)).length : 0, left = items[ii] ? items[ii].sets.filter(s => !s.done && isWorkRow(s)).length : 0;
    if (did && left && !past) {
      mutate(n => {
        const row = replacedRow(n[ii], exId);
        row._k = trainUid(); row.id = 'swap_' + trainUid(); row.sets = row.sets.slice(0, left);
        while (row.sets.length < left) row.sets.push(Object.assign({}, row.sets[row.sets.length - 1] || { type: 'work' }, { id: 's' + trainUid(), done: false, reps: null }));
        n[ii].sets = n[ii].sets.filter(s => s.done); n[ii].superset = null;
        n.splice(ii + 1, 0, row);
      });
      setFocus(ii + 1);
    } else mutate(n => { n[ii] = replacedRow(n[ii], exId); });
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
  const [scanFor, setScanFor] = useState(null);         // the line a photo is being taken for
  const [stationDone, setStationDone] = useState({});   // lines answered in this session, whatever could be kept
  function pickStation(ii, useId) {
    const row = items[ii];
    if (!row) return;
    setStationDone(m => Object.assign({}, m, { [row._k]: true }));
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
    if (showToast && (own || started || !session)) showToast((own ? (ex ? ex.name : 'That') + ' is your ' + Training.lineTitle(block, row, t.custom) + ' at ' + where + '.'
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
    mutate(n => {
      const by = {};
      n.forEach(x => { by[x._k] = x; });
      n.splice(0, n.length, ...keys.map(k => by[k]).filter(Boolean));
      Training.dropBrokenGroups(n, 'superset');
    });
    if (openKey != null && keys.indexOf(openKey) >= 0) setFocus(keys.indexOf(openKey));
  }
  // Pair with the next movement. Supersets are almost always adjacent, so "make a superset" needing
  // a multi-select picker would be ceremony for nothing.
  function toggleSuperset(ii) {
    keep('pair');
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
  const lowOf = (it) => (it.target && +it.target.repLow) || 0;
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
      prior.forEach(l => { if (l.sessionId && !Training.isDraft(l)) loggedIds[l.sessionId] = 1; });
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
      // The picture the session was drawn as, and what each lift did against last time.
      cols: items.map(it => ({ key: it._k, name: titleOf(it), sets: it.sets.filter(x => (x.type || 'work') !== 'warmup' && (x.done || !x.optional)).map(x => setState(x, lowOf(it))) })).filter(c => c.sets.length),
      ups: items.reduce((a, it) => a + work(it).filter(x => (x.type || 'work') === 'work' && x.lastTime && +x.lastTime.reps > 0 && setState(x, lowOf(it)) === 'up').length, 0),
      seen: items.reduce((a, it) => a + work(it).filter(x => x.lastTime && +x.lastTime.reps > 0).length, 0),
      lifts: items.map(it => {
        const did = work(it), str = x => num(x.weightKg, it.exerciseId) + ' × ' + (x.reps == null ? '–' : x.reps);
        if (!did.length) return null;
        const up = did.filter(x => setState(x, lowOf(it)) === 'up')[0], old = did.filter(x => x.lastTime && +x.lastTime.reps > 0)[0];
        const vs = up && up.lastTime && +up.lastTime.reps > 0 ? up : old;
        return { k: it._k, name: titleOf(it), kg: num(did[0].weightKg, it.exerciseId), note: (exNotes[it.exerciseId] || '').trim() || null,
          reps: did.map(x => ({ n: x.reps == null ? '–' : x.reps, up: setState(x, lowOf(it)) === 'up', kg: num(x.weightKg, it.exerciseId) })), up: !!up && !!old, best: did.some(x => x.pr), was: vs ? str(vs.lastTime) : null, now: str(up || vs || did[0]),
          detail: setsSummary(did, kg => wStr(kg, it.exerciseId)) };
      }).filter(Boolean),
      next: past ? null : nextSession(block, session, t.logs.concat([{ sessionId: sessionId, blockId: blockId, dateISO: dateISO, endedAt: 'now', sets: log.sets }]), dateISO),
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

  // "Back to the session" from the send-off: ending one by accident costs a tap to put right.
  const openWas = useRef(null);
  function reopen() {
    trainUpdate(update, (tr) => {
      const l = tr.logs.filter(x => x.id === logId)[0];
      if (l) l.endedAt = null;
      if (openWas.current) tr.open = openWas.current;
    });
    setSignOff(null);
  }
  function finish() {
    openWas.current = t.open || null;
    setRestState(null); clean(); setSheet(null);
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
        // Correcting an old one does not make it today's.
        if (!past || !tr.logs[i].endedAt) tr.logs[i].endedAt = new Date().toISOString();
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
    return a + left * ((restFor(it.target, it.exerciseId) + 40) / 60);
  }, 0));
  const exNow = it0 ? Training.byId(it0.exerciseId, t.custom) : null;
  const specNowOf = it0 ? specOf(it0.exerciseId) : null;
  const unit = specNowOf ? machineSuffix(specNowOf, units).trim() : unitLabel(units);
  const body = !!it0 && isBodyweightLift(it0.exerciseId, t.custom);
  const askKit = !!(it0 && it0.slot && !it0.slot.answered && Training.slotOf(it0.slot.key));
  const titleOf = (it) => (it.slot && !it.slot.answered && Training.slotOf(it.slot.key) ? Training.slotOf(it.slot.key).name : Training.lineTitle(block, it, t.custom));
  const num = (kg, exId) => {
    const v = Training.toMachine(kg, specOf(exId));
    return isBodyweightLift(exId, t.custom) ? (v > 0 ? 'BW+' + v : v < 0 ? 'BW−' + (-v) : 'BW') : v > 0 ? String(v) : 'BW';
  };
  const say = (kg, exId) => (isBodyweightLift(exId, t.custom) || !(kg > 0) ? num(kg, exId) : wStr(kg, exId));
  const name = (session && session.name) || (existing && existing.name) || 'Empty session';
  const firstSentence = (s) => { const c = String(s || '').split(/(?<=[.!?])\s/)[0]; return c.length > 110 ? c.slice(0, 107).replace(/\s+\S*$/, '') + '…' : c; };

  /* What next time looks like, by the rule that will actually write next time's page
     (Training.progressExercise), so the finish page cannot promise a weight the plan does not give. */
  const nextTime = (it) => {
    const did = it.sets.filter(s => s.done && (s.type || 'work') === 'work');
    if (!block || !it.target || !did.length || isBodyweightLift(it.exerciseId, t.custom)) return null;
    const p = Training.progressExercise(it.target, did, Training.byId(it.exerciseId, t.custom), { style: block.style, spec: specOf(it.exerciseId) });
    return p.action === 'load' && +p.weightKg > 0 ? { k: it._k, name: titleOf(it), to: wStr(p.weightKg, it.exerciseId) } : null;
  };
  // Level three times running, by the check the plan already uses, on a line there are weeks left to change.
  const stuck = (it) => {
    if (!block || !session || !it.id || !it.sets.some(s => s.done && isWorkRow(s))) return false;
    if (Training.slotReach(block, session.id, it.id, (session.week || 1) + 1) < 1) return false;
    const pre = Training.prefillSets({ exerciseId: it.exerciseId, target: it.target || {} }, t.logs, t.custom, preFor(it.exerciseId));
    return !!pre.stalled;
  };
  const picker = swapping != null && (
    <ExercisePicker db={db} update={update} title={signOff ? 'Swap from next week' : 'Find a lift'}
      basedOn={items[swapping] && items[swapping].exerciseId}
      offer={Training.replacementsFor(items[swapping] || {}, {
        style: block && block.style, custom: t.custom,
        equipment: gym ? Training.gymEquipment(gym).equipment : t.prefs.equipment,
        dislikes: t.prefs.dislikes,
        currentExerciseIds: items.map(x => x.exerciseId),
      })}
      onPick={(id) => { if (signOff) swapFromNextWeek(swapping, id); else changeTo(swapping, id); setSwapping(null); }}
      onClose={() => setSwapping(null)} />
  );
  // Chosen on the finish page: today stays as it was lifted, and the plan changes from next week.
  function swapFromNextWeek(ii, exId) {
    const it = items[ii], to = Training.byId(exId, t.custom), was = JSON.parse(JSON.stringify(block.sessions));
    trainUpdate(update, (tr) => { const b = tr.blocks.filter(x => x.id === block.id)[0]; if (b) Training.swapSlotInBlock(b, session.id, it.id, exId, (session.week || 1) + 1); });
    setNextSwap(m => Object.assign({}, m, { [it._k]: to ? to.name : exId }));
    showToast && showToast((to ? to.name : 'Changed') + ' from next week.', 'Undo', () => {
      trainUpdate(update, (tr) => { const b = tr.blocks.filter(x => x.id === block.id)[0]; if (b) b.sessions = was; });
      setNextSwap(m => { const o = Object.assign({}, m); delete o[it._k]; return o; });
    });
  }

  if (signOff) {
    const askIt = items.filter(it => asking[it._k]).pop();
    return (
      <>
        <SessionSignOff db={db} facts={signOff} units={units} onDone={onFinish} onBack={reopen}
          next={items.map(nextTime).filter(Boolean)}
          stuck={items.map((it, i) => ({ it, i })).filter(x => stuck(x.it)).map(x => ({ k: x.it._k, name: titleOf(x.it), to: nextSwap[x.it._k] || null, onSwap: () => setSwapping(x.i) }))}
          ask={askIt ? { name: titleOf(askIt), onPick: (v) => answer(askIt, v) } : null} />
        {picker}
      </>
    );
  }

  const lo = (tgt0 && +tgt0.repLow) || 8, hi = (tgt0 && +tgt0.repHigh) || Math.max(lo, 12);
  const sel0 = !!(sel && it0 && sel.k === it0._k), fixing = sel0 && row0 && row0.done;
  const kgNow = row0 ? (fixing && draft != null ? draft : shownKg(it0, si0)) : 0;
  const needsWeight = !!row0 && !body && !(kgNow > 0) && !noWeight[it0._k];
  const work0 = it0 ? it0.sets.filter(isWorkRow) : [];
  const liftDone = !!it0 && work0.length > 0 && work0.every(s => s.done);
  const leave0 = row0 ? planLeft(it0, si0) : null;
  const partner = it0 && it0.superset ? items.filter(x => x !== it0 && x.superset === it0.superset)[0] : null;
  const freshLift = !!row0 && !it0.sets.some(s => s.done);
  const openIi = firstOpen(items);
  const asks = !!it0 && !!asking[it0._k] && !sel0;

  /* The pencil column: this lift the last few times it was done, by the day it was done. */
  const pages = it0 ? lbPages(t.logs, it0.exerciseId, it0.id, dateISO, logId, 3) : [];
  const page = pages[Math.min(ago, Math.max(0, pages.length - 1))] || null;
  const nthOf = (si) => it0.sets.slice(0, si + 1).filter(s => (s.type || 'work') !== 'warmup').length - 1;
  const wasAt = (si, pg) => { const x = pg && pg.sets[nthOf(si)]; return x && +x.reps > 0 ? x : null; };
  const was0 = row0 && row0.type !== 'warmup' ? (pages[0] ? wasAt(si0, pages[0]) : row0.lastTime && +row0.lastTime.reps > 0 ? row0.lastTime : null) : null;

  /* The easy ones, up to the first set. Asked for when the plan asks for them, or when this is the
     first lift to touch the muscle; after that you are warm. */
  const muscle0 = exNow && (exNow.primary || [])[0];
  const cold = !!it0 && (it0.warmups != null || !items.slice(0, focus).some(x => ((Training.byId(x.exerciseId, t.custom) || {}).primary || [])[0] === muscle0));
  const ups = row0 && freshLift && !past && !it0.sets.some(s => s.type === 'warmup') && kgNow > 0 && !body && specNowOf.unit !== 'pin'
    ? Training.warmupSets(kgNow, exNow, { count: it0.warmups, spec: specNowOf }) : [];
  const upAt = it0 ? warmed[it0.id || it0._k] || 0 : 0;
  const warm = cold && !sel0 && ups[upAt] ? ups[upAt] : null;
  const warmLine = ups.length ? 'Warm up ' + ups.map(u => Training.toMachine(u.weightKg, specNowOf) + ' × ' + u.reps).join(', ') : null;
  const barKg = warm ? warm.weightKg : kgNow;
  const barLine = row0 && t.prefs.plateCalc !== false && exNow && Training.usesBar(exNow) && barKg > 0 && specNowOf.unit !== 'pin' ? plateBarLine(barKg, units) : null;

  const prevDone = row0 ? it0.sets.slice(0, si0).filter(s => s.done && (s.type || 'work') === 'work' && !s.backOff).pop() : null;
  const guess = !row0 ? 0 : fixing ? +row0.reps || lo : row0.type === 'warmup' ? parseInt(row0.targetReps, 10) || 8 : lbLikely(prevDone, was0, body ? 0 : kgNow, tgt0);
  const repsNow = reps != null ? reps : guess;
  const effort = row0 && row0.backOff ? '15% under your top set' : leave0 == null ? '' : row0.type === 'drop' ? 'Drop set' : leave0 > 0 ? 'Stop ' + leave0 + ' short' : 'All you have';
  const lastRow = !!row0 && si0 === it0.sets.length - 1;

  // The one thing to do next, the way a page of a logbook sets it: a rep more, or the new weight.
  const goal = () => {
    if (!it0) return 'Nothing in it yet. Add what you are about to do.';
    if (askKit) return 'What are you using today?';
    if (fixing) return 'Put it right, then keep it.';
    if (!row0 || asks) return liftDone ? 'All done here.' : 'Nothing left on this one.';
    if (warm) return 'Warm-up. ' + warm.reps + ' easy ' + (warm.reps === 1 ? 'one' : 'ones') + '.';
    if (row0.type === 'warmup') return 'Warm-up. Keep it easy.';
    if (needsWeight) {
      const own = pages.length ? null : Training.lastReference(t.logs, it0.exerciseId, today, t.custom);
      // A machine that stands in for the plan's lift here: what you did on that one is the place to start.
      const from = !own && !pages.length && it0.baseExerciseId && it0.baseExerciseId !== it0.exerciseId ? Training.lastReference(t.logs, it0.baseExerciseId, today, t.custom) : null;
      const ref = own || (from ? Object.assign({}, from, { borrowed: true }) : null);
      return ref && ref.borrowed ? 'New to you. You did ' + wStr(ref.best.weightKg, it0.exerciseId) + ' × ' + ref.best.repsAtBest + ' on ' + ((Training.byId(ref.fromId, t.custom) || {}).name || 'the plain version').toLowerCase() + '.' : 'New to you. Pick a weight you know you can do.';
    }
    if (it0.technique && lastRow && it0.technique.length < 60) return 'Last set: ' + it0.technique.replace(/\.$/, '') + '.';
    if (row0.backOff) return 'Lighter set, 15% under your top set.';
    if (row0.optional) return 'Optional. Got another one in you?';
    if (session && session.deload && freshLift) return 'Easy week. Same weight, plenty left.';
    const range = lo === hi ? lo : lo + ' to ' + hi;
    if (!was0) return pages.length ? 'Extra set. Get ' + lo + ' or more.' : 'First time in the book. Get ' + range + '.';
    const w = +was0.weightKg || 0, r = +was0.reps;
    if (kgNow > w + 0.01 && !body) return (prevDone && +prevDone.weightKg < kgNow - 0.01 ? 'Up a notch. Get ' : 'Up from ' + wStr(w, it0.exerciseId) + '. Get ') + lo + ' or more.';
    if (kgNow < w - 0.01) return (prevDone && +prevDone.weightKg > kgNow + 0.01 ? 'Lighter now. Get ' : 'Lighter today. Get ') + range + '.';
    return r + ' last time. Get ' + (r + 1) + '.';
  };
  /* THE SECOND LINE: where you stand against your best, what one more rep would be, or one thing to think
     about while you lift. One at a time, from your own book and the lift's own cue, never made up. */
  const nudges = (() => {
    if (!row0 || past || askKit || warm || row0.type === 'warmup' || needsWeight || fixing) return [];
    const out = { gap: null, best: null, cue: null };
    if (bestPast && bestPast.count) {
      const b = Training.foldSessionSets(Object.assign({}, bestPast, { repsAt: Object.assign({}, bestPast.repsAt) }), it0.sets.filter((s, i) => i !== si0 && s.done && (s.type || 'work') === 'work'));
      const bw = body ? bodyWeightOn(db, dateISO) : 0, gap = b.weightKg - kgNow, top = num(b.weightKg, it0.exerciseId) + '\u00a0×\u00a0' + b.repsAtBest;
      let need = 0;
      for (let r = 1; r <= hi + 2 && !need; r++) if (Training.prKind(kgNow, r, b, bw)) need = r;
      if (b.weightKg > 0 || body) out.gap = gap > 0.01 && !body && specNowOf.unit !== 'pin' ? wStr(gap, it0.exerciseId) + ' under your best, ' + top + '.' : gap < -0.01 && !body ? 'Heavier than you have ever gone.' : Math.abs(gap) <= 0.01 ? 'Your best here is ' + top + '.' : null;
      if (need >= Math.min(lo, 3) && gap > -0.01) out.best = lbMany(need, 'rep') + ' is a new best.';
    }
    const c = Training.cueSource(exNow, t.custom), one = c ? firstSentence(c.text) : '';
    out.cue = one && one.length <= 58 ? one : ['Focus on execution. Own every rep.', 'Slow on the way down.', 'Full range, every rep the same.'][nthOf(si0) % 3];
    return [out.gap, out.cue, out.best].filter(Boolean);
  })();
  const saysNow = goal();
  const tip = nudges.length && !asks && saysNow.length <= 44 ? nudges[nthOf(si0) % nudges.length] : null;
  const restOn = rest ? items[rest.goIi != null && items[rest.goIi] ? rest.goIi : focus] : null;
  const restNext = () => {
    if (!restOn) return 'Rest is up';
    const i = items.indexOf(restOn), si = restOn.sets.findIndex(s => !s.done && isWorkRow(s));
    if (si < 0) return openIi >= 0 ? 'Next: ' + titleOf(items[openIi]) : 'That was the last one';
    const rl = restOn.target ? Training.repLabel(restOn.target).replace('-', ' to ') : '';
    return (i !== focus ? titleOf(restOn) + ', ' : '') + say(shownKg(restOn, si), restOn.exerciseId) + (rl ? ', ' + rl : '');
  };
  const restAge = rest ? rest.seconds - restLeft : 0;
  const stageRest = rest && !past ? { left: restLeft, total: rest.seconds, tone: rest.tone, next: restNext(),
    told: restAge < 6 && !!rest.said,
    said: restAge < 6 && rest.said ? rest.said : asks && openIi >= 0 ? 'Next: ' + titleOf(items[openIi]) : restOn && restOn !== it0 ? 'Next: ' + titleOf(restOn)
      : (() => { const say2 = [saysNow].concat(nudges.filter(x => x.length <= 44)); return say2[Math.floor((restAge - 6) / 9) % say2.length] || saysNow; })() } : null;

  // Under the name: how the machine is set for you, or whose it is, and what to load.
  const setup0 = it0 ? setupOf(it0.exerciseId) : '';
  const mapped = it0 && it0.gymMapped && exNow && exNow.name !== titleOf(it0) ? 'On ' + exNow.name : null;
  const under = askKit || !it0 ? null : mapped
    || (it0.slot && it0.slot.answered && Training.slotOf(it0.slot.key) ? Training.slotOf(it0.slot.key).name + ' in the plan' : null)
    || (it0.baseExerciseId && it0.baseExerciseId !== it0.exerciseId ? 'Instead of ' + ((Training.byId(it0.baseExerciseId, t.custom) || {}).name || 'the plan’s lift').toLowerCase() : null)
    || (it0.id && session && (session.exercises || []).some(x => x.id === it0.id && x.addedBy) ? 'Added by Macrosaurus' : null)
    || (partner ? 'Paired with ' + titleOf(partner) : null);
  // One line. How it is set up and what to load come first; what it stands in for only when there is neither.
  const sub = [setup0, barLine ? barLine.charAt(0).toUpperCase() + barLine.slice(1) : null].filter(Boolean).join(' · ') || under || (it0 && it0.planNote && firstSentence(it0.planNote).length <= 90 ? firstSentence(it0.planNote) : 'How to do it, and your best');

  const note0 = it0 ? exNotes[it0.exerciseId] || '' : '';
  const oldNote = pages.filter(p => p.note)[0];
  // A note that says where the seat goes is a set-up, and a set-up is shown before the first set for good.
  const setupish = !!note0 && /\b(seat|pad|pin|handle|notch|hole|bench|height|peg|setting|slot|back ?rest)\b/i.test(note0) && note0.trim() !== setup0;

  // Two taps in the same second are one set. A thumb on a bench bounces.
  const once = (fn) => () => { const now = Date.now(); if (now - lastTap.current < 700) return; lastTap.current = now; fn(); };
  const write = once(() => logSet(repsNow, fixing ? kgNow : null));
  const setKg = (kg) => { if (fixing) setDraft(kg); else { setField(focus, si0, 'weightKg', kg); if (kg === 0) setNoWeight(m => Object.assign({}, m, { [it0._k]: true })); } setReps(fixing ? reps : null); };
  const stepReps = (d) => setReps(Math.max(1, Math.min(60, repsNow + d)));
  const flipLift = (d) => { const to = focus + d; if (to >= 0 && to < items.length) goTo(to); };

  /* One question at a time, on a strip above the button and never in place of it: about today, then
     about this lift. Nothing here stops you logging the set. */
  const ask = (text, yes, onYes, no, onNo) => (
    <div className="lb-ask">
      <p>{text}</p>
      <div className="flex"><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={onYes}>{yes}</button><button type="button" className="tl-link quiet" onClick={onNo}>{no}</button></div>
    </div>
  );
  const question = !it0 || askKit || asks || sel0 ? null : adjust ? ask(<><b>Readiness {readiness}.</b> {adjust.text}</>, adjust.action === 'trim' ? 'Trim it' : 'Ease off', () => {
    keep('ease');
    mutate(n => {
      (adjust.drop || []).slice().sort((a, b) => b.index - a.index).forEach(d => { n.splice(d.index, 1); });
      if (adjust.rirDelta) n.forEach(it => {
        if (it.target) it.target = Object.assign({}, it.target, { rir: Math.min(5, (it.target.rir || 2) + adjust.rirDelta) });
        it.sets.forEach(s => { if (s.targetRir != null) s.targetRir = Math.min(5, s.targetRir + adjust.rirDelta); });
      });
    });
    showToast && showToast(adjust.action === 'trim' ? 'Session trimmed for today.' : 'Session eased off for today.');
    setAdjust(null);
  }, 'Run as written', () => setAdjust(null))
    : unavailable.length > 0 ? ask(<><b>Not at {gym ? gym.name : 'this gym'}:</b> {unavailable.map(u => (Training.byId(u.exerciseId, t.custom) || {}).name).filter(Boolean).join(', ')}.</>, 'Swap them', () => {
      keep('swap');
      mutate(n => { unavailable.forEach(u => { if (u.alt && n[u.index]) n[u.index] = replacedRow(n[u.index], u.alt); }); });
      showToast && showToast('Swapped for what is here.');
      setUnavailable([]);
    }, 'Leave them', () => setUnavailable([]))
    : setupish && !past && !noSetup[note0] ? ask('Is that how you set the machine up?', 'Save as set-up', () => saveSetup(focus, note0), 'Just a note', () => setNoSetup(m => Object.assign({}, m, { [note0]: true })))
    // Which lift, then which machine for it.
    : it0.choice && !it0.slot && freshLift && it0.choice.options.indexOf(it0.exerciseId) >= 0 ? <div className="lb-either"><p>The plan says either</p><ChoiceToggle item={it0} custom={t.custom} onPick={(id) => pickChoice(focus, id)} locked={false} /></div>
    : !past && row0 && block && !stationDone[it0._k] && !setup0 && Training.stationAsks(block, it0, gym, t.custom, t.prefs.stationSkips)
      ? <div className="lb-ask one"><b>Which machine here?</b>
        <button type="button" className="tl-link" onClick={() => setStationFor(focus)} aria-label="Pick my machine. Your numbers stay on it, and it is asked once">Pick it</button>
        <button type="button" className="tl-link quiet" onClick={() => pickStation(focus, null)} aria-label="No particular one">Any</button></div>
    : it0.swap && freshLift ? ask('Level 3 times running. A change of lift usually moves it.', 'Change it', () => setSwapping(focus), 'Keep it', () => mutate(n => { n[focus].swap = null; }))
    : null;

  const tabs = items.map((it, i) => {
    const w = it.sets.filter(isWorkRow), did = w.filter(s => s.done).length;
    return { key: it._k, name: titleOf(it), did: did, of: w.length, on: i === focus, full: w.length > 0 && did === w.length, pair: !!it.superset, join: !!it.superset && !!items[i + 1] && items[i + 1].superset === it.superset };
  });
  const wrote = (it) => it.sets.filter(s => s.done && (s.type || 'work') !== 'warmup');
  const undoBtn = undos.length > 0 && <button type="button" className="tl-link" onClick={undoLast} aria-label={'Undo the last ' + ({ set: 'set', swap: 'swap', skip: 'skip', pair: 'pairing', order: 'move' }[undos[undos.length - 1].label] || 'change')}>Undo</button>;
  // Busy machine: one tap puts it at the end. On the last lift there is no later, so it is a skip.
  const later = !!it0 && !past && items.some((x, i) => i !== focus && x.superset !== (it0.superset || 0) && isOpen(x));
  const laterBtn = it0 && <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => (later ? comeBack(focus) : skipLift(focus))}>{later ? 'Do it later' : it0.sets.some(s => s.done) ? 'Skip the rest' : 'Skip it'}</button>;
  const effortBox = (it) => <EffortAsk onPick={(v) => answer(it, v)} />;

  const unitWord = body ? 'kg added' : unit;
  // How many sets the plan asked for, and the last one still to do: the one that goes when you do fewer.
  const planSets = tgt0 ? +tgt0.sets || 0 : 0;
  const lastTodo = it0 ? it0.sets.map((s, i) => (!s.done && isWorkRow(s) ? i : -1)).filter(i => i >= 0).pop() : -1;
  const lines = !it0 || askKit ? [] : it0.sets.map((s, si) => ({ s, si })).filter(x => !(x.s.type === 'warmup' && x.s.done && x.si !== si0));

  return (
    <div className="tl lb fade-in" ref={pageRef}
      onTouchStart={e => { const p = e.touches[0]; swipe.current = e.target.closest && e.target.closest('input,.lb-tabs,.lb-strip,[role=dialog],.fixed') ? null : { x: p.clientX, y: p.clientY }; }}
      onTouchEnd={e => { const a = swipe.current, p = e.changedTouches[0]; swipe.current = null; if (!a || sheet) return; const dx = p.clientX - a.x; if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(p.clientY - a.y)) flipLift(dx < 0 ? 1 : -1); }}>
      <div className="lb-top">
        <button type="button" onClick={onExit} aria-label={past ? 'Back. Changes are saved' : 'Back to Train. The session keeps running'}><Icon.arrow_left width="24" /></button>
        {(away || party) && stageRest ? <span className="lb-clock" aria-hidden="true">{stageRest.left > 0 ? fmtClock(stageRest.left) : 'GO'}</span>
          : <span className="lb-title"><b className="truncate">{past ? 'Editing ' + relativeDay(dateISO, today).toLowerCase() : name}</b>{!past && elapsed < 6 * 3600 && <i title="How long you have been here">{fmtClock(elapsed)}</i>}</span>}
        <button type="button" onClick={() => setSheet('all')} aria-label={'All lifts in this session. ' + doneSets + ' of ' + totalSets + ' sets done'}>All lifts</button>
      </div>
      {!past && <LogStage buddy={db.buddy} kind="play" says={stageRest ? null : saysNow} tip={tip} rest={stageRest} best={party} />}
      {items.length > 0 && <LiftTabs tabs={tabs} onPick={goTo} />}

      <div className="lb-page">
        {it0 && (
          <div className="lb-h">
            <h1><button type="button" onClick={() => setSheet('about')} aria-label={titleOf(it0) + '. How to do it, history and set-up'}>
              <span className="tl-name">{titleOf(it0)}</span><span className="lb-sub">{sub}</span>
            </button></h1>
            <button type="button" className="tl-link" onClick={() => setSheet('change')} aria-label={'Change ' + titleOf(it0) + '. Another lift, or photograph a machine'}>Change</button>
          </div>
        )}

        {askKit && (() => {
          const sl = Training.slotOf(it0.slot.key);
          const eq = gym ? Training.gymEquipment(gym).equipment : null;
          return (
            <div className="px-4 pt-3">
              <p className="text-[15px] mb-3">The plan says {sl.name.toLowerCase()}. What are you using? It stays for the rest of {(block && block.name) || 'the programme'}.</p>
              <div className="grid grid-cols-2 gap-2.5" role="group" aria-label={'Kit for ' + sl.name}>
                {sl.options.filter(o => Training.byId(o.id, t.custom)).map(o => {
                  const ex2 = Training.byId(o.id, t.custom), away = eq && eq.indexOf(ex2.equipment) === -1;
                  return (
                    <button key={o.id} type="button" onClick={() => pickSlot(focus, o.id, true)} className="pixel-box text-left px-3 py-2" style={{ minHeight: 64, background: 'var(--card)', opacity: away ? 0.55 : 1 }}>
                      <span className="block text-[16px]" style={{ fontWeight: 600 }}>{o.kit}</span>
                      <span className="block text-[12px] truncate" style={{ color: 'var(--muted)' }}>{away ? 'Not at ' + gym.name : ex2.name}</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" onClick={() => setSlotFor(focus)} className="tl-link" style={{ paddingLeft: 0 }}>Something else</button>
            </div>
          );
        })()}

        {question}
        {lines.length > 0 && (
          <div className="lb-table">
            <div className="lb-heads">
              <span />
              {pages.length > 1
                ? <button type="button" onClick={() => setAgo(a => (a + 1) % pages.length)} aria-label={lbWhen(page.dateISO, dateISO) + '. Turn back another page'}>{lbWhen(page.dateISO, dateISO)}</button>
                : <span>{page ? lbWhen(page.dateISO, dateISO) : 'Before'}</span>}
              <span>{past ? 'That day' : 'Today'}{unitWord ? ', ' + unitWord : ''}</span>
            </div>
            {warm && (
              <div className="lb-line now" data-line="warm">
                <span className="lb-no" /><span className="lb-was">Warm-up</span>
                <span className="lb-today"><span className="lb-big">{num(warm.weightKg, it0.exerciseId)}</span><i>×</i><span className="lb-big">{warm.reps}</span></span>
              </div>
            )}
            {lines.map(({ s, si }) => {
              const w = wasAt(si, page), isWarm = s.type === 'warmup', tag = isWarm ? 'W' : nthOf(si) + 1, now = si === si0 && !warm && !asks;
              const old = <span className="lb-was">{isWarm ? 'Warm-up' : w ? num(w.weightKg, it0.exerciseId) + ' × ' + w.reps : s.optional ? 'Optional' : pages.length ? '' : s.lastTime && +s.lastTime.reps > 0 ? num(s.lastTime.weightKg, it0.exerciseId) + ' × ' + s.lastTime.reps : 'New'}</span>;
              if (now) {
                const v = needsWeight ? 'Set' : num(kgNow, it0.exerciseId);
                return (
                  <div key={s.id || si} className="lb-line now" data-line="now" aria-current="true">
                    <span className="lb-no">{tag}</span>{old}
                    <span className="lb-today">
                      <button type="button" className="lb-kg" onClick={() => setSheet('weight')} aria-label={needsWeight ? 'Set the weight' : 'Weight, ' + say(kgNow, it0.exerciseId) + '. Change it'}><span className="lb-big" style={{ fontSize: v.length > 6 ? 16 : v.length > 4 ? 22 : v.length > 3 ? 26 : 30 }}>{v}</span></button>
                      <i>×</i>
                      <button type="button" className="lb-pm" disabled={repsNow <= 1} onClick={() => stepReps(-1)} aria-label="One rep fewer"><LbSign /></button>
                      <button type="button" className="lb-reps lb-big" onClick={() => setStrip(!strip)} aria-expanded={strip} aria-label={lbMany(repsNow, 'rep') + '. Pick another number'}>{repsNow}</button>
                      <button type="button" className="lb-pm" onClick={() => stepReps(1)} aria-label="One rep more"><LbSign plus /></button>
                    </span>
                  </div>
                );
              }
              if (s.done) {
                const up = setState(s, lo) === 'up';
                return (
                  <button key={s.id || si} type="button" className="lb-line" data-line="done" onClick={() => { clean(); setSel({ k: it0._k, si }); }}
                    aria-label={'Set ' + tag + ', ' + say(s.weightKg, it0.exerciseId) + ' for ' + lbMany(s.reps, 'rep') + (s.pr ? ', new best' : up ? ', beat last time' : '') + '. Correct it'}>
                    <span className="lb-no">{tag}</span>{old}
                    <span className="lb-today lb-ink" style={{ color: up ? 'var(--good-ink)' : 'var(--lb-ink)' }}>{num(s.weightKg, it0.exerciseId)} × {s.reps == null ? '–' : s.reps}
                      {up && <svg width="14" height="14" viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden="true"><path d="M3 0h1v1h1v1h1v1h1v1h-2v3h-3v-3h-2v-1h1v-1h1v-1h1z" fill="currentColor" /></svg>}
                      {s.pr && <em>New best</em>}</span>
                  </button>
                );
              }
              return (
                <button key={s.id || si} type="button" className="lb-line" data-line="todo" onClick={() => { clean(); setSel(sel0 && si === si0 ? null : { k: it0._k, si }); }} aria-label={'Set ' + tag + (s.optional ? ', optional' : '') + ', still to do. Go to it'}>
                  <span className="lb-no">{tag}</span>{old}<span className="lb-today lb-todo">{s.backOff ? 'Lighter, ' + num(shownKg(it0, si), it0.exerciseId) : s.type === 'drop' ? 'Drop set' : ''}</span>
                </button>
              );
            })}
            {strip && row0 && !warm && <RepStrip key={si0} at={repsNow} lo={lo} hi={hi} onPick={(n) => { setReps(n); setStrip(false); }} />}
            <div className="lb-sets">
              <span aria-live="polite"><b>{lbMany(work0.length, 'set')}</b>{!planSets ? '' : work0.length >= planSets && work0.length <= planSets + (+tgt0.setsOptional || 0) ? ', as planned' : ', plan says ' + Training.setsLabel(tgt0)}</span>
              <button type="button" className="lb-pm" disabled={lastTodo < 0 || it0.sets.length < 2} onClick={() => removeSet(focus, lastTodo)} aria-label="One set fewer"><LbSign /></button>
              <button type="button" className="lb-pm" onClick={() => addSet(focus)} aria-label="One set more"><LbSign plus /></button>
            </div>
            <label className="lb-note"><span className="sr-only">Note for {titleOf(it0)}</span>
              <KeepInput key={it0._k} value={note0} onSave={(v) => setExNote(it0.exerciseId, v)} placeholder={oldNote ? lbWhen(oldNote.dateISO, dateISO) + ': ' + oldNote.note : 'Write a note'} maxLength={240} />
            </label>
          </div>
        )}
        {!it0 && <p className="px-4 pt-6 text-[17px]" style={{ color: 'var(--muted)' }}>Next time it comes back with your weights in.</p>}
      </div>

      <div className="lb-foot">
        {!it0 ? <Btn style={{ minHeight: 64 }} onClick={() => setPicking(true)}>Add the first lift</Btn>
          : askKit ? <div className="lb-acts">{laterBtn}{undoBtn}</div>
          : asks ? (
            <>
              <div className="lb-aim"><b>Any more reps in you?</b></div>
              {effortBox(it0)}
              <div className="lb-acts"><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => answer(it0, null)}>{openIi >= 0 ? 'Skip, go to ' + titleOf(items[openIi]) : 'Skip'}</button>{undoBtn}</div>
            </>
          ) : row0 ? (
            <>
              <div className="lb-aim">
                {fixing ? <b>Change set {nthOf(si0) + 1} to</b> : warm || row0.type === 'warmup' ? <b>Easy ones first</b>
                  : <><b>{row0.optional ? 'Optional set' : 'Set ' + (nthOf(si0) + 1) + ' of ' + work0.length}</b><span>{row0.backOff ? '' : 'Aim for '}{lo === hi ? lbMany(lo, 'rep') : lo + ' to ' + hi}{exNow && exNow.unilateral ? ' each side' : ''}{effort ? '. ' + effort : ''}</span></>}
              </div>
              {warm ? <Btn className="lb-go" style={{ minHeight: 64 }} onClick={once(() => warmStep(false))}>Warm-up done</Btn>
                : needsWeight ? <Btn className="lb-go" style={{ minHeight: 64 }} onClick={() => setSheet('weight')}>Set the weight</Btn>
                : <Btn className="lb-go" style={{ minHeight: 64 }} onClick={write}>{fixing ? 'Change to ' : 'Write in '}{num(kgNow, it0.exerciseId)} × {repsNow}</Btn>}
              <div className="lb-acts">
                {fixing ? <><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={clean}>Leave it</button><button type="button" className="tl-link" onClick={() => untick(focus, si0)}>Not done</button>{it0.sets.length > 1 && <button type="button" className="tl-link" onClick={() => removeSet(focus, si0)}>Remove set</button>}</>
                  : sel0 ? <><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={clean}>Back to the next set</button>{it0.sets.length > 1 && <button type="button" className="tl-link" onClick={() => removeSet(focus, si0)}>Remove set</button>}</>
                  : warm ? <><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => warmStep(true)}>Skip warm-ups</button>{undoBtn}</>
                  : needsWeight ? <><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => setNoWeight(m => Object.assign({}, m, { [it0._k]: true }))}>No weight used</button>{undoBtn}</>
                  : row0.optional && openIi >= 0 ? <><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => goTo(openIi)}>Skip it</button>{undoBtn}</>
                  : row0.optional ? <><button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={finish}>Skip it and finish</button>{undoBtn}</>
                  : <>{laterBtn}{undoBtn}</>}
              </div>
            </>
          ) : (
            <>
              <div className="lb-aim"><b>{work0.length === 1 ? 'That set is done' : 'All ' + work0.length + ' sets done'}</b><span>Tap one to correct it</span></div>
              {openIi >= 0 ? <Btn className="lb-go" style={{ minHeight: 64 }} onClick={() => goTo(openIi)}>{(items[openIi].sets.some(s => s.done) ? 'Back to ' : 'Next: ') + titleOf(items[openIi])}</Btn>
                : <Btn className="lb-go" style={{ minHeight: 64 }} onClick={finish}>{past ? 'Save and close' : 'Finish'}</Btn>}
              <div className="lb-acts"><span />{undoBtn}</div>
            </>
          )}
      </div>

      {sheet === 'weight' && row0 && (() => {
        const step = specNowOf.explicit ? specNowOf.step : Training.round(units === 'lb' ? Training.loadUnit(exNow, null, 0) * 2.20462 : Training.loadUnit(exNow, null, kgNow), 2);
        const spec = Object.assign({}, specNowOf, { step: step }), used = usedKg(it0), m = (kg) => Training.toMachine(kg, spec);
        const v = m(kgNow), edge = (d) => { const to = Training.nextWeight(kgNow, d, exNow, Object.assign({}, spec, { explicit: true }), used); return d < 0 && !(to < kgNow) ? null : m(to); };
        const next = kgNow > 0 && tgt0 && !body ? Training.goUpAt(kgNow, tgt0, exNow, { style: block && block.style, spec: specNowOf }) : null;
        const bare = Math.round((v - step) * 100) / 100;
        return (
          <WeightSheet key={it0._k} value={v} unitWord={body ? 'kg' : unit || 'kg'} spec={spec} bodyweight={body}
            down={body ? bare : edge(-1)} up={body || !(kgNow > 0) ? Math.round((v + step) * 100) / 100 : edge(1)}
            next={next ? wStr(next.kg, it0.exerciseId) + ' next, once you get ' + lbMany(next.reps, 'rep') + (next.all && work0.length > 1 ? ' on every set.' : '.') : kgNow > 0 ? '' : 'What is on it, as the machine says it.'}
            where={gym ? gym.name : null} guess={specNowOf.explicit ? null : Training.guessLoadUnit(t.logs, it0.exerciseId, t.custom)}
            onSet={(x) => setKg(Training.fromMachine(x, specNowOf))}
            onSpec={(patch) => saveSpec(focus, Object.assign({}, spec, patch))}
            onRelabel={(mode) => {
              const exId = it0.exerciseId; let n = 0;
              trainUpdate(update, (tr) => { n = Training.relabelLoads(tr.logs, exId, mode); });
              showToast && showToast('Your old numbers are relabelled.'); setSheet(null);
            }}
            onClose={() => setSheet(null)} />
        );
      })()}

      {sheet === 'about' && it0 && (() => {
        const best = Training.exerciseHistory(t.logs, it0.exerciseId).slice().sort((a, b) => (b.topWeight - a.topWeight) || (b.topReps - a.topReps))[0];
        const cue = Training.cueFor(it0.exerciseId, t.custom), secs = restFor(tgt0, it0.exerciseId);
        const setRestOf = (v) => {
          trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { liftRest: Object.assign({}, tr.prefs.liftRest, { [it0.exerciseId]: v }) }); });
          setRest(r => (r ? Object.assign({}, r, { endsAt: Math.max(Date.now(), r.endsAt + (v - secs) * 1000), seconds: Math.max(1, r.seconds + v - secs) }) : r));
        };
        return (
          <Sheet title={titleOf(it0)} onClose={() => setSheet(null)}>
            {(it0.planNote || cue || it0.note) && (
              <div className="flex flex-col gap-1.5 text-[16px]" style={{ lineHeight: '23px' }}>
                {it0.planNote && <p>{it0.planNote}</p>}
                {cue && cue !== it0.planNote && <p>{firstSentence(cue)}</p>}
                {it0.note && <p style={{ color: 'var(--muted)' }}>{it0.note}</p>}
                {warmLine && <p style={{ color: 'var(--muted)' }}>{warmLine}</p>}
                {exNow && <button type="button" className="tl-link text-left" style={{ paddingLeft: 0 }} onClick={() => { setSheet(null); setHelp('why:' + it0.exerciseId); }}>How to do it, and why it is here</button>}
              </div>
            )}
            <div>
              <div className="flex items-baseline justify-between"><SheetLabel>In the book</SheetLabel>{best && best.topWeight > 0 && <span className="text-[14px]" style={{ color: 'var(--muted)' }}>Best {wStr(best.topWeight, it0.exerciseId)} × {best.topReps}</span>}</div>
              {pages.length ? pages.map(p => (
                <div key={p.dateISO} className="lb-hist"><span className="text-[14px]" style={{ color: 'var(--muted)', width: 104 }}>{lbWhen(p.dateISO, dateISO)}</span><span className="flex-1 min-w-0 text-[16px] tnum">{setsSummary(p.sets, kg => num(kg, it0.exerciseId))}{p.note && <span className="block text-[14px]" style={{ color: 'var(--muted)', fontStyle: 'italic' }}>{p.note}</span>}</span></div>
              )) : <p className="text-[15px] py-2" style={{ color: 'var(--muted)' }}>First time. It starts here.</p>}
              {pages.length > 0 && <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => { setSheet(null); setPastFor(it0.exerciseId); }}>Every time you have done it</button>}
            </div>
            <div className="flex flex-col">
              <label className="lb-set"><span>Set-up</span><KeepInput value={setup0} onSave={(v) => saveSetup(focus, v)} maxLength={120} placeholder="Seat 3, handles in" aria-label="How you set this machine up" /></label>
              {!past && t.prefs.restTimer !== false && (
                <div className="lb-set"><span>Rest</span>
                  <span className="flex items-center"><button type="button" className="lb-pm" disabled={secs <= 0} onClick={() => setRestOf(Math.max(0, secs - 15))} aria-label="15 seconds less rest"><LbSign /></button>
                    <b className="tnum text-center" style={{ width: 60, fontSize: 17 }} aria-live="polite">{secs > 0 ? fmtClock(secs) : 'Off'}</b>
                    <button type="button" className="lb-pm" onClick={() => setRestOf(Math.min(600, secs + 15))} aria-label="15 seconds more rest"><LbSign plus /></button></span></div>
              )}
              <button type="button" className="tl-opt text-[16px]" style={{ fontWeight: 600, borderTop: '1px solid var(--hairline)', color: 'var(--link)' }} onClick={() => setSheet('more')}>More for this lift</button>
            </div>
          </Sheet>
        );
      })()}

      {sheet === 'more' && it0 && (() => {
        const after = items[focus + 1], started = it0.sets.some(s => s.done), li = it0.sets.map((s, i) => (!s.done && isWorkRow(s) ? i : -1)).filter(i => i >= 0).pop();
        const saves = after ? Math.round(Math.min(work0.length, after.sets.filter(isWorkRow).length) * restFor(tgt0, it0.exerciseId) / 60) : 0;
        const type = li != null ? it0.sets[li].type || 'work' : 'work';
        return (
          <Sheet title="More for this lift" onClose={() => setSheet(null)}>
            <OptionRows onClose={() => setSheet(null)} rows={[
              it0.superset ? { label: 'Stop pairing', sub: 'Back to normal rests', onClick: () => toggleSuperset(focus) }
                : after && !after.superset && !past && { label: 'Pair with ' + titleOf(after), sub: 'One of each, then rest. Saves about ' + saves + ' min', onClick: () => toggleSuperset(focus) },
              li != null && { label: 'Last set: ' + (type === 'drop' ? 'drop set' : type === 'failure' ? 'all you have' : 'like the others'), sub: 'Tap to change it: like the others, drop set, all you have', keepOpen: true,
                onClick: () => mutate(n => { n[focus].sets[li].type = type === 'work' ? 'drop' : type === 'drop' ? 'failure' : 'work'; }) },
              tgt0 && { label: 'Sets and reps', sub: Training.setsLabel(tgt0) + ' × ' + Training.repLabel(tgt0).replace('-', '–') + ', today or for the rest of the programme', onClick: () => openTarget(focus) },
              !past && block && !it0.slot && { label: 'Which machine is this?', sub: it0.gymMapped && exNow ? exNow.name : 'The one you use for this line here', onClick: () => setStationFor(focus) },
              { label: 'Log warm-ups as sets', sub: 'Adds them above the working sets', disabled: started || specNowOf.unit === 'pin' || !(kgNow > 0), onClick: () => addWarmups(focus) },
              started && { label: 'Take it out of the session', sub: 'Its logged sets go too. Undo brings it back', danger: true, onClick: () => removeExercise(focus) },
            ]} />
          </Sheet>
        );
      })()}

      {sheet === 'change' && it0 && (
        <ChangeSheet db={db} line={it0} gym={gym}
          alts={Training.replacementsFor(it0, { style: block && block.style, custom: t.custom, limit: 5,
            equipment: gym ? Training.gymEquipment(gym).equipment : t.prefs.equipment, dislikes: t.prefs.dislikes, currentExerciseIds: items.map(x => x.exerciseId) })}
          lastOf={(id) => { const h = lbPages(t.logs, id, null, dateISO, logId, 1)[0]; return h ? say(+h.sets[0].weightKg || 0, id) : null; }}
          onPick={(id) => { setSheet(null); changeTo(focus, id); }}
          onKit={it0.slot && !it0.sets.some(s => s.done) ? () => { setSheet(null); setSlotFor(focus); } : null}
          onPhoto={() => { setSheet(null); setScanFor(focus); }} onSearch={() => { setSheet(null); setSwapping(focus); }}
          skip={it0.sets.some(s => s.done) ? 'Skip the rest of it today' : 'Skip it today'} onSkip={() => skipLift(focus)} onClose={() => setSheet(null)} />
      )}

      {sheet === 'all' && (
        <Sheet title={name} onClose={() => setSheet(null)}>
          <div>
            <p className="text-[14px] mb-1" style={{ color: 'var(--muted)' }}>{doneSets} of {totalSets} sets done{!past && minsLeft > 0 ? ', about ' + minsLeft + ' min left' : ''}{items.length > 1 ? '. Drag to change the order' : ''}</p>
            {dnd.order.map(k => items.findIndex(x => x._k === k)).filter(i => i >= 0).map((i, at) => {
              const it = items[i], rp = dnd.rowProps(it._k);
              const w = it.sets.filter(isWorkRow), d = wrote(it), full = w.length > 0 && w.every(s => s.done), opt = it.sets.filter(x => x.optional && !x.done).length, k0 = shownKg(it, it.sets.findIndex(isWorkRow));
              return <div key={it._k} ref={rp.ref} data-drag-id={it._k} onPointerDown={rp.onPointerDown} className={'lb-drag' + (i === focus ? ' on' : '')} style={rp.style}><LogRow tall no={at + 1} full={full} on={i === focus} name={titleOf(it)} reps={d.map(s => ({ n: s.reps, kg: num(s.weightKg, it.exerciseId), up: setState(s, lowOf(it)) === 'up' }))}
                plan={d.length ? num(d[0].weightKg, it.exerciseId) + ' ×' : Training.setsLabel({ sets: w.length, setsOptional: opt }) + ' × ' + (k0 > 0 ? say(k0, it.exerciseId) : it.target ? Training.repLabel(it.target).replace('-', '–') : 'open')}
                label={titleOf(it) + (full ? ', done. Look back at it' : d.length ? ', started. Go to it' : ', go to it')} onClick={() => { if (!dnd.justDropped()) goTo(i); }} />{items.length > 1 && <DragHandle dnd={dnd} id={it._k} label={titleOf(it)} />}</div>;
            })}
          </div>
          <OptionRows onClose={() => setSheet(null)} rows={[
            { label: 'Add a lift', sub: 'Something that is not in the plan', onClick: () => setPicking(true) },
            !past && block && { label: 'Short on time', sub: 'About ' + minsLeft + ' min left. Cut it to fit', disabled: allWorkDone, onClick: () => setShortOpen(true) },
            { label: 'Session note', sub: notes ? notes.slice(0, 60) : 'How it felt, what to change next week', onClick: () => setNotesOpen(true) },
            !past && { label: t.prefs.restTimer === false ? 'Turn the rest timer on' : 'Turn the rest timer off', sub: t.prefs.restTimer === false ? 'A countdown starts when you write a set in' : 'No countdown after a set',
              onClick: () => {
                const on = t.prefs.restTimer === false;
                trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { restTimer: on }); });
                if (!on) setRest(null);
              } },
            { label: past ? 'Save and close' : 'Finish now', sub: doneSets ? lbMany(doneSets, 'set') + ' saved' : 'Nothing logged, so nothing saved', onClick: finish },
          ]} />
        </Sheet>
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

      {shortOpen && <ShortSheet lines={leftLines()} custom={t.custom} nameOf={k => titleOf(items.filter(x => x._k === k)[0] || items[0])} onApply={applyFit} onClose={() => setShortOpen(false)} />}
      {help && <TrainHelp topic={help} db={db} onClose={() => setHelp(null)}
        onHideForGood={() => { trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { hideHelp: true }); }); setHelp(null); }} />}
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
      {picker}
      {scanFor != null && items[scanFor] && (
        <MachineScan db={db} update={update} gym={gym} planId={Training.planMovement(items[scanFor])}
          onDone={(id) => { const ii = scanFor; setScanFor(null); changeTo(ii, id); }} onClose={() => setScanFor(null)} />
      )}
      {/* The weeks already trained are never touched: they are a record of what you actually did, and
          rewriting them to match a decision made afterwards would make your own history lie. */}
      {swapScope && (() => {
        const from = Training.byId(swapScope.from, t.custom), to = Training.byId(swapScope.to, t.custom);
        return (
          <Sheet title={'Keep ' + (to ? to.name : 'this') + '?'} onClose={() => setSwapScope(null)}>
            <OptionRows onClose={() => setSwapScope(null)} rows={[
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
          </Sheet>
        );
      })()}
    </div>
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

// What the machine in front of you actually shows. A stack that reads in pounds, a pin you move by
// hand, plates you load a side at a time: each is a different kind of number, and the app cannot
// tell which from the name. So it asks once, remembers it for this machine at this gym, and from
// then on types, shows and steps in the machine's own terms.
const STEPS = { kg: [1, 1.25, 2, 2.5, 5], lb: [2.5, 5, 10, 15], pin: [1] };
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
  // Sound off is sound off. The notification below still comes, or a phone in a pocket says nothing.
  if (!prefs || prefs.restSound !== false) try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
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
  const [scanning, setScanning] = useState(false);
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
          {!q && <button type="button" onClick={() => setScanning(true)} aria-label="Photograph a machine to name it" className="h-11 px-2 flex items-center gap-1.5 shrink-0 text-[15px]" style={{ color: 'var(--link)', fontWeight: 600 }}><Icon.cam width="24" />Photo</button>}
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
      {scanning && <MachineScan db={db} update={update} gym={pickGym} planId={basedOn || null} z={(z || 80) + 5}
        onDone={(id) => { setScanning(false); onPick(id); }} onClose={() => setScanning(false)} />}
    </div>
  );
}

// A user-invented movement still has to say what it trains, or it would sit in the plan
// contributing nothing and quietly making the coverage audit wrong.
/* ---- which machine, for one line, at this gym ----------------------------------------------------
   The fastest path to "exactly this machine": the ones you have already saved that do this job,
   what you use for the same line at your other gyms, the library's own versions of it, or the
   machine in front of you, saved now with its brand and units. See design-plans/41. */
/* The two ways to a lift that is not on the list, side by side wherever one is being chosen. */
function FindBar({ onPhoto, onSearch }) {
  return (
    <div className="lb-find">
      <button type="button" onClick={onPhoto}><Icon.cam width="24" /><span>Photograph the machine</span></button>
      <button type="button" onClick={onSearch}><Icon.search width="24" /><span>Search every lift</span></button>
    </div>
  );
}
/* Changing the lift you are on: the machine in front of you, any lift by name, then what the plan
   allows, your own machines for it and what does the same job, each with what you last lifted. */
function ChangeSheet({ db, line, gym, alts, lastOf, onPick, onKit, onPhoto, onSearch, skip, onSkip, onClose }) {
  const t = tdb(db);
  const plan = Training.byId(Training.planMovement(line), t.custom), root = plan ? plan.variantOf || plan.id : null;
  const family = plan ? [plan.id, root].concat(Training.variantsOf(root, t.custom).map(v => v.id)) : [];
  const here = gym && gym.machines ? Object.keys(gym.machines).map(k => gym.machines[k].use) : [];
  const listed = alts.map(a => a.id);
  const mine = Training.yourExercises(t.custom, t.logs).filter(r => r.ex.id !== line.exerciseId && listed.indexOf(r.ex.id) < 0 && family.indexOf(r.ex.variantOf) >= 0)
    .sort((a, b) => (here.indexOf(b.ex.id) >= 0 ? 1 : 0) - (here.indexOf(a.ex.id) >= 0 ? 1 : 0)).slice(0, 3).map(r => ({ id: r.ex.id, name: r.ex.name }));
  const written = alts.filter(a => a.kind === 'original' || a.kind === 'plan'), same = alts.filter(a => written.indexOf(a) < 0);
  const list = (label, rows) => rows.length > 0 && (
    <div>
      <SheetLabel>{label}</SheetLabel>
      {rows.map(a => { const last = lastOf(a.id); return (
        <button key={a.id} type="button" className="lb-alt" onClick={() => onPick(a.id)}><span className="min-w-0 flex-1">{a.name}</span><span className="tnum shrink-0" style={{ color: 'var(--muted)', fontWeight: 400 }}>{last || 'New'}</span></button>
      ); })}
    </div>
  );
  return (
    <Sheet title="Change this lift" onClose={onClose}>
      <FindBar onPhoto={onPhoto} onSearch={onSearch} />
      {onKit ? <button type="button" className="lb-alt" onClick={onKit}>Same job, other kit</button> : list('In the plan', written)}
      {list('Your machines', mine)}
      {!onKit && list('Same job', same)}
      <button type="button" className="tl-link text-left" style={{ paddingLeft: 0 }} onClick={onSkip}>{skip}</button>
    </Sheet>
  );
}
const STATION_BRANDS = ['Hammer Strength', 'Life Fitness', 'Technogym', 'Cybex', 'Matrix', 'Prime', 'Panatta', 'Gym80', 'Hoist', 'Nautilus', 'Atlantis'];
function StationSheet({ db, update, block, line, gym, onPick, onClose }) {
  const t = tdb(db);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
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
      <FindBar onPhoto={() => setScanning(true)} onSearch={() => setSearching(true)} />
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
      <Section title="Or add it" className="!mb-0">
        <Row title="New machine" sub="Its brand, and how its weight reads, so the numbers are honest" onClick={() => setAdding(true)} />
        {library.length > 0 && library.slice(0, 4).map(ex => (
          <Row key={ex.id} title={ex.name} sub={mark(ex.id) || 'A standard version'} onClick={() => onPick(ex.id)} />
        ))}
      </Section>
      <button type="button" onClick={() => onPick(null)} className="w-full text-[13px] text-center" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
        No particular machine: {plan ? plan.name.toLowerCase() : 'as written'}
      </button>
      {scanning && <MachineScan db={db} update={update} gym={gym} planId={planId} onDone={(id) => { setScanning(false); onPick(id); }} onClose={() => setScanning(false)} />}
      {adding && <CustomExercise db={db} update={update} basedOn={planId} brandChips noScan onDone={(id) => { setAdding(false); onPick(id); }} onClose={() => setAdding(false)} />}
      {searching && <ExercisePicker db={db} update={update} title={'Your ' + title} basedOn={planId} z={87}
        onPick={(id) => { setSearching(false); onPick(id); }} onClose={() => setSearching(false)} />}
    </Sheet>
  );
}

function CustomExercise({ db, update, initialName, basedOn, onDone, onClose, brandChips, noScan }) {
  const [scanning, setScanning] = useState(false);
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
  // Every machine is saved in the one style (maker, then the lift), whatever way round it was typed.
  const styled = Training.styleName(name, brand);
  const unchanged = !!parent && norm2(name) === norm2(parent.name);
  function save(skipTwin) {
    if (!name.trim() || !primary.length || unchanged) return;
    const cand = { name: styled, variantOf: likeId || null, brand: brand.trim() || null };
    if (!skipTwin) {
      const dup = Training.findDuplicate(cand, t0.custom);
      if (dup) { setTwin(dup); return; }
    }
    const id = 'cu_' + trainUid();
    trainUpdate(update, (tr) => {
      const made = {
        id: id, name: styled, equipment: equipment,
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
      {!noScan && <Row icon={<Icon.cam width="24" />} title={'Photograph it instead' + tasteSuffix('machine_scan')} sub="Reads the maker and the lift, and names it for you" onClick={() => setScanning(true)} />}
      <Field label="Name"><TextInput value={name} onChange={e => typeName(e.target.value)} placeholder="What do you call it?" />
        {name.trim() && !unchanged && styled !== name.trim() && <p className="text-[13px] mt-1" style={{ color: 'var(--muted)' }}>Saved as <b style={{ color: 'var(--text2)' }}>{styled}</b></p>}
      </Field>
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
      {scanning && <MachineScan db={db} update={update} gym={gym} planId={basedOn || null} z={96} onDone={onDone} onClose={() => setScanning(false)} />}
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