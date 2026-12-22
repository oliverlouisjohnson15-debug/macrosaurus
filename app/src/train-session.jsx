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

// What comes after this one, for the send-off: the next session in the week, else the first of the next.
function nextSession(block, session, logs, dateISO) {
  if (!block || !session) return null;
  const did = {};
  logs.forEach(l => { if (l.sessionId) did[l.sessionId] = 1; });
  const week = session.week || 1;
  const left = (block.sessions || []).filter(s => !did[s.id] && (s.week || 1) >= week)
    .sort((a, b) => (a.week || 1) - (b.week || 1) || a.dayOfWeek - b.dayOfWeek)[0];
  if (!left) return null;
  const dow = left.dayOfWeek, today = (new Date(dateISO + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const when = !(dow >= 0 && dow <= 6) ? null : (left.week || 1) === week && dow === today + 1 ? 'tomorrow' : (left.week || 1) === week && dow <= today ? null : 'on ' + WEEKDAYS_FULL[dow];
  return { name: left.name.split(' - ')[0], when: when };
}

function SessionPlayer({ db, update, showToast, sessionId, blockId, freeform, openLogId, onExit, onFinish, onFocusMode, gym, short }) {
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
  const [focus, setFocus] = useState(() => (past ? 0 : Math.max(0, items.findIndex(it => it.sets.some(s => !s.done && isWorkRow(s))))));
  const [sel, setSel] = useState(null);          // { k, si }: a set tapped by hand, over the one that is next
  const [undo, setUndo] = useState(null);        // the set just logged, and what was there before
  const [shift, setShift] = useState(0);         // how far the rep pad has been moved with Fewer and More
  const [noWeight, setNoWeight] = useState({});  // lifts you have said use no weight
  const [listOpen, setListOpen] = useState(false);
  const [menuMore, setMenuMore] = useState(false);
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
  const [menuOpen, setMenuOpen] = useState(null);  // index of the exercise whose options are open
  const [unitsFor, setUnitsFor] = useState(null);   // index of the movement whose machine units are open
  const [setupFor, setSetupFor] = useState(null);   // index of the movement whose setup note is open
  const [help, setHelp] = useState(null);          // which "?" explainer is open
  const [pastFor, setPastFor] = useState(null);    // exercise id whose history sheet is open
  const [noteOpen, setNoteOpen] = useState(null);  // exercise id whose note field is open
  const [lift, setLift] = useState({ ii: -1, n: 0 });  // bumped on each tick, so the buddy does the rep too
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
  function goTo(ii) {
    setFocus(ii); setSel(null); setShift(0);
    setMenuOpen(null);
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

  /* TAPPING THE REPS IS THE LOG. One write: the weight that was on screen, the reps you tapped, and
     whether it is a record, all worked out before `mutate`, because React runs that updater later and
     anything read back straight after is the old value. */
  function logSet(reps) {
    const ii = focus, si = si0;
    if (!row0) return;
    const kg = shownKg(it0, si), wasDone = !!row0.done, type = row0.type || 'work';
    const bwKg = isBodyweightLift(it0.exerciseId, t.custom) ? bodyWeightOn(db, dateISO) : 0;
    let hit = null;
    if (type === 'work' && reps > 0 && (kg > 0 || bwKg > 0)) {
      const best = Training.bestBefore(t.logs, it0.exerciseId, dateISO, logId);
      Training.foldSessionSets(best, it0.sets.filter((prev, pi) => pi < si && prev.done && (prev.type || 'work') === 'work'));
      hit = Training.prKind(kg, reps, best, bwKg);
    }
    const next = Object.assign({}, row0, { weightKg: kg, reps: reps, done: true });
    if (bwKg > 0) next.bwKg = bwKg;
    if (hit) next.pr = hit.label || 'New best'; else delete next.pr;
    const after = items.map((x, i) => (i === ii ? Object.assign({}, x, { sets: x.sets.map((s, k) => (k === si ? next : s)) }) : x));
    mutate(n => {
      n[ii].sets[si] = Object.assign({}, next, { id: n[ii].sets[si].id });
      if (type === 'work' && !next.backOff) syncBackOff(n[ii]);
    });
    setSel(null); setShift(0);
    if (kg > 0 && !t.prefs.sawWarmupHint) trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { sawWarmupHint: true }); });
    if (wasDone) return;   // putting a set right is not a new set: no rest, no fanfare

    setUndo({ k: it0._k, si: si, prev: row0, ii: ii });
    // Two buzzes for a lift finished, one for a set: through a pocket they should not feel the same.
    const optional = after[ii].sets.some(s => !s.done && s.optional);
    const liftOver = !after[ii].sets.some(s => !s.done && isWorkRow(s));
    try { if (navigator.vibrate) navigator.vibrate(hit ? [30, 50, 30, 50, 90] : liftOver ? [14, 60, 22] : 15); } catch (_) {}
    if (hit) prFanfare(t.prefs);
    setLift(l => ({ ii, n: (l.ii === ii ? l.n : 0) + 1 }));

    // Where you go. Round a superset first; then the same lift; then the next one with work left,
    // which is not always the next one along.
    const mate = mateDue(after, ii);
    let to = ii;
    if (mate >= 0) to = mate;
    else if (it0.superset) {
      const back = after.findIndex(x => x.superset === it0.superset && x.sets.some(s => !s.done && isWorkRow(s)));
      to = back >= 0 ? back : nextUnfinished(after, ii);
    } else if (liftOver && !optional) to = nextUnfinished(after, ii);
    if (to >= 0 && to !== ii) setFocus(to);

    // A drop set and the next leg of a superset are defined by NOT resting into them.
    const follow = after[ii].sets[si + 1];
    const none = mate >= 0 || (follow && follow.type === 'drop' && !follow.done) || (to < 0 && !optional);
    if (t.prefs.restTimer && !none && !past) {
      const secs = restFor(it0.target);
      const goIi = to >= 0 ? to : ii;
      setRest({ endsAt: Date.now() + secs * 1000, seconds: secs, alerted: false, goIi: goIi,
        from: titleOf(after[goIi]) });
    } else setRest(null);
  }
  // What is left, as lines the engine can fit into the minutes you have.
  const leftLines = () => items.map(it => ({ key: it._k, exerciseId: it.exerciseId, rest: restFor(it.target), superset: it.superset || null,
    sets: it.sets.filter(s => !s.done && isWorkRow(s)).length, started: it.sets.some(s => s.done) })).filter(l => l.sets > 0);
  function applyFit(fit) {
    const was = items.slice(), at = focus;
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
    setFocus(Math.max(0, i)); setSel(null); setShift(0);
    showToast && showToast('Session cut to about ' + fit.after + ' min.', 'Undo', () => { mutate(n => { n.splice(0, n.length, ...was); }); setFocus(at); });
  }
  function undoLog() {
    if (!undo) return;
    const i = items.findIndex(x => x._k === undo.k);
    if (i >= 0 && items[i].sets[undo.si]) {
      mutate(n => {
        n[i].sets[undo.si] = Object.assign({}, undo.prev, { id: n[i].sets[undo.si].id });
        if (undo.bumpSi != null && n[i].sets[undo.bumpSi] && !n[i].sets[undo.bumpSi].done) n[i].sets[undo.bumpSi].weightKg = undo.bumpWas;
        syncBackOff(n[i]);
      });
      setFocus(i);
    }
    setUndo(null); setSel(null); setShift(0); setRest(null);
  }
  function untick(ii, si) {
    mutate(n => { n[ii].sets[si].done = false; delete n[ii].sets[si].pr; });
    if (undo && undo.k === items[ii]._k && undo.si === si) { setUndo(null); setRest(null); }
    setSel(null);
  }
  /* How much was left on the set just logged. It answers itself: well over what the plan wanted and
     the next set goes up one step, with the new weight said in the same breath. */
  function rate(left) {
    const i = undo ? items.findIndex(x => x._k === undo.k) : -1;
    if (i < 0 || !items[i].sets[undo.si]) return;
    const it = items[i], s = it.sets[undo.si], planned = planLeft(it, undo.si) || 0;
    const nextSi = it.sets.findIndex((x, k) => k > undo.si && !x.done && isWorkRow(x) && !x.backOff);
    const easy = left >= planned + 2;
    const up = easy && nextSi >= 0 && +s.weightKg > 0;
    const kg = up ? Training.round(+s.weightKg + Training.loadUnit(Training.byId(it.exerciseId, t.custom), specOf(it.exerciseId), +s.weightKg), 2) : null;
    mutate(n => {
      n[i].sets[undo.si].rir = left;
      if (up) n[i].sets[nextSi].weightKg = kg;
      else if (undo.bumpSi != null && n[i].sets[undo.bumpSi] && !n[i].sets[undo.bumpSi].done) n[i].sets[undo.bumpSi].weightKg = undo.bumpWas;
    });
    setUndo(u => u && Object.assign({}, u, { easy: easy, bump: kg },
      up ? { bumpSi: nextSi, bumpWas: u.bumpSi === nextSi ? u.bumpWas : it.sets[nextSi].weightKg } : { bumpSi: null }));
  }
  // Out of today, never out of the plan. What you have already logged on it stays; Undo puts it back.
  function skipLift(ii) {
    const it = items[ii], done = it.sets.filter(s => s.done);
    const was = items.slice();
    if (done.length) mutate(n => { n[ii].sets = n[ii].sets.filter(s => s.done); });
    else mutate(n => { n.splice(ii, 1); Training.dropBrokenGroups(n, 'superset'); });
    const rest2 = done.length ? items.map((x, i) => (i === ii ? Object.assign({}, x, { sets: done }) : x)) : items.filter((x, i) => i !== ii);
    const at = nextUnfinished(rest2, done.length ? ii : ii - 1);
    setFocus(at >= 0 ? at : Math.max(0, Math.min(ii, rest2.length - 1)));
    setSel(null); setShift(0);
    showToast && showToast((done.length ? 'The rest of ' : '') + titleOf(it) + ' skipped this session.', 'Undo', () => {
      mutate(n => { n.splice(0, n.length, ...was); }); setFocus(ii);
    });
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
  // The fine adjustment, from the movement's menu: one step, a row at a time.
  function move(ii, delta) {
    const to = ii + delta;
    if (to < 0 || to >= items.length) return;
    const keys = items.map(x => x._k);
    keys.splice(to, 0, keys.splice(ii, 1)[0]);
    applyOrder(keys);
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
      // The picture the session was drawn as, and what each lift did against last time.
      cols: items.map(it => ({ key: it._k, name: titleOf(it), sets: it.sets.filter(x => (x.type || 'work') !== 'warmup' && (x.done || !x.optional)).map(setState) })).filter(c => c.sets.length),
      lifts: items.map(it => {
        const did = work(it), str = x => num(x.weightKg, it.exerciseId) + ' × ' + (x.reps == null ? '–' : x.reps);
        if (!did.length) return null;
        const up = did.filter(x => setState(x) === 'up')[0], old = did.filter(x => x.lastTime && +x.lastTime.reps > 0)[0];
        const vs = up && up.lastTime && +up.lastTime.reps > 0 ? up : old;
        return { name: titleOf(it), up: !!up && !!old, best: did.some(x => x.pr), was: vs ? str(vs.lastTime) : null, now: str(up || vs || did[0]),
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
  /* ---- the options ---------------------------------------------------------------------------
     One sheet for this lift and the session. The things done mid-session are on it; the ones done once
     a month are a tap further in. */
  function renderMenu() {
    const ii = menuOpen === 'session' ? -1 : menuOpen, it = items[ii];
    const close = () => { setMenuOpen(null); setMenuMore(false); };
    const after = it && items[ii + 1];
    const ex = it && Training.byId(it.exerciseId, t.custom);
    const started = it && it.sets.some(s => s.done);
    const saves = after ? Math.round(Math.min(it.sets.filter(isWorkRow).length, after.sets.filter(isWorkRow).length) * restFor(it.target) / 60) : 0;
    const work = it ? it.sets.filter(isWorkRow) : [];
    const canStation = it && !past && block && !it.slot;
    if (it && menuMore) {
      return (
        <Sheet title={titleOf(it)} onClose={close}>
          <OptionRows onClose={close} rows={[
            { label: 'Sets and reps', sub: it.target ? Training.setsLabel(it.target) + ' × ' + Training.repLabel(it.target).replace('-', '–') + ', today or for the rest of the programme' : 'No target on this one', disabled: !it.target, onClick: () => openTarget(ii) },
            { label: exNotes[it.exerciseId] ? 'Edit note' : 'Add a note', sub: exNotes[it.exerciseId] || 'How it felt, what to change', onClick: () => setNoteOpen(it.exerciseId) },
            { label: 'Machine setup', sub: setupOf(it.exerciseId) || 'Seat height, pad position, handles. Shown before your first set.', onClick: () => setSetupFor(ii) },
            { label: 'Machine units', sub: specOf(it.exerciseId).explicit ? Training.specLabel(specOf(it.exerciseId)) : 'Follows your settings (' + unitLabel(units) + '). Tap if this one reads in pounds, pins or plates', onClick: () => setUnitsFor(ii) },
            { label: 'Log warm-up sets', sub: 'Adds them above the working sets', disabled: started || specOf(it.exerciseId).unit === 'pin' || !(shownKg(it, 0) > 0), onClick: () => addWarmups(ii) },
            row0 && ii === focus && row0.type !== 'warmup' && { label: 'This set is ' + (row0.type === 'drop' ? 'a drop set' : row0.type === 'failure' ? 'to failure' : 'a normal set'), sub: 'Tap to change it: normal, drop set, to failure', keepOpen: true, onClick: () => cycleType(ii, si0) },
            row0 && ii === focus && it.sets.length > 1 && { label: row0.done ? 'Delete this set' : 'One set fewer', sub: row0.done ? 'Takes the logged set out' : 'Today only', onClick: () => removeSet(ii, si0) },
            { label: 'Move earlier', disabled: ii === 0, keepOpen: true, onClick: () => move(ii, -1) },
            { label: 'Move later', disabled: ii >= items.length - 1, keepOpen: true, onClick: () => move(ii, 1) },
            started && { label: 'Take it out of the session', sub: 'Its logged sets go too', danger: true, onClick: () => removeExercise(ii) },
          ]} />
        </Sheet>
      );
    }
    return (
      <Sheet title={it ? titleOf(it) : name} onClose={close}>
        {it && <OptionRows onClose={close} rows={[
          { label: 'Swap this lift', sub: (it.alts && it.alts.length ? it.alts.length + (it.alts.length === 1 ? ' swap' : ' swaps') + ' from the plan first. ' : '') + 'Same sets and reps', onClick: () => (it.slot ? setSlotFor(ii) : setSwapping(ii)) },
          it.superset ? { label: 'Stop pairing', sub: 'Back to normal rests', onClick: () => toggleSuperset(ii) }
            : after && !after.superset && { label: 'Pair with ' + titleOf(after), sub: 'Go back and forth with no rest between. Saves about ' + saves + ' min', onClick: () => toggleSuperset(ii) },
          ex && { label: 'How to do it', sub: Training.cueFor(it.exerciseId, t.custom) ? 'The one thing to get right, and why it is here' : 'Why it is here', onClick: () => setHelp('why:' + it.exerciseId) },
          Training.exerciseHistory(t.logs, it.exerciseId).length > 0 && { label: 'History', sub: 'Every time you have done it', onClick: () => setPastFor(it.exerciseId) },
          canStation && { label: 'Which machine here?', sub: it.gymMapped && ex ? ex.name : 'Pick or photograph the one you use', onClick: () => setStationFor(ii) },
          { label: 'Add a set', sub: 'Makes it ' + (work.length + 1), onClick: () => addSet(ii) },
          { label: started ? 'Skip the rest of it' : 'Skip this lift', sub: 'Today only. It stays in the plan', disabled: work.length > 0 && work.every(s => s.done), onClick: () => skipLift(ii) },
          { label: 'More for this lift', sub: 'Sets and reps, notes, setup, units, order', keepOpen: true, onClick: () => setMenuMore(true) },
        ]} />}
        <div>
          <SheetLabel>{past ? 'This session' : 'The session, ' + Math.max(1, Math.round(elapsed / 60)) + ' min in'}</SheetLabel>
          <OptionRows onClose={close} rows={[
            { label: 'Add a lift', sub: 'Something that is not in the plan', onClick: () => setPicking(true) },
            !past && block && { label: 'Short on time', sub: 'About ' + minsLeft + ' min left. Cut it to fit', disabled: allWorkDone, onClick: () => setShortOpen(true) },
            { label: 'Session notes', sub: notes ? notes.slice(0, 60) : 'How it felt, what to change next week', onClick: () => setNotesOpen(true) },
            !past && { label: t.prefs.restTimer === false ? 'Turn the rest timer on' : 'Turn the rest timer off', sub: t.prefs.restTimer === false ? 'A countdown starts when you log a set' : 'No countdown after a set',
              onClick: () => {
                const on = t.prefs.restTimer === false;
                trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { restTimer: on }); });
                if (!on) setRest(null);
              } },
            { label: past ? 'Save and close' : 'Finish here', sub: doneSets ? doneSets + (doneSets === 1 ? ' set' : ' sets') + ' saved' : 'Nothing logged, so nothing saved', onClick: finish },
          ]} />
        </div>
      </Sheet>
    );
  }

  /* ---- the screen ------------------------------------------------------------------------------
     Design 50. One lift at a time, and everything about it in reach of one thumb: the session drawn
     as its sets, the set you are on, the weight, one strip that says the one thing worth saying, and
     the reps to tap. There is no page to scroll and no table to keep level with. */
  if (signOff) {
    return <SessionSignOff db={db} facts={signOff} units={units} onDone={onFinish} onBack={reopen} />;
  }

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
  const lo = (tgt0 && +tgt0.repLow) || 8, hi = (tgt0 && +tgt0.repHigh) || Math.max(lo, 12);
  const kgNow = row0 ? shownKg(it0, si0) : 0;
  const last0 = row0 && row0.lastTime && +row0.lastTime.reps > 0 ? row0.lastTime : null;
  const lastKg = last0 ? +last0.weightKg || 0 : null;
  const gold = last0 ? padGold(lo, { reps: last0.reps, weightKg: lastKg }, kgNow) : null;
  const from = Math.max(1, padWindow(lo, hi, row0 && row0.done ? +row0.reps : gold || (last0 && +last0.reps) || 0) + shift);
  const jump = hi > 20 ? 10 : 5;
  const needsWeight = !!row0 && !body && !(kgNow > 0) && !noWeight[it0._k];
  const work0 = it0 ? it0.sets.filter(isWorkRow) : [];
  const liftDone = !!it0 && work0.length > 0 && work0.every(s => s.done);
  const leave0 = row0 ? planLeft(it0, si0) : null;
  const nextIi = it0 ? nextUnfinished(items, focus) : -1;
  const partner = it0 && it0.superset ? items.filter(x => x !== it0 && x.superset === it0.superset)[0] : null;
  const nth = row0 ? it0.sets.slice(0, si0 + 1).filter(s => (s.type || 'work') !== 'warmup').length : 0;
  const typeName = row0 && (SET_TYPES.filter(x => x.v === (row0.type || 'work'))[0] || SET_TYPES[0]);
  const name = (session && session.name) || (existing && existing.name) || 'Empty session';
  const sel0 = sel && it0 && sel.k === it0._k;
  const mapped = it0 && it0.gymMapped && exNow && exNow.name !== titleOf(it0) ? 'On ' + exNow.name : null;
  const under = askKit ? null : mapped
    || (it0 && it0.slot && it0.slot.answered && Training.slotOf(it0.slot.key) ? Training.slotOf(it0.slot.key).name + ' in the plan' : null)
    || (it0 && it0.baseExerciseId && it0.baseExerciseId !== it0.exerciseId ? 'Instead of ' + ((Training.byId(it0.baseExerciseId, t.custom) || {}).name || 'the plan’s lift').toLowerCase() : null)
    || (it0 && it0.id && session && (session.exercises || []).some(x => x.id === it0.id && x.addedBy) ? 'Added by Macrosaurus' : null);

  // Shorter phones get a shorter picture, so the reps stay on the first screen.
  const tall = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
  const room = tall < 700 ? 42 : tall < 790 ? 60 : 80;
  const cols = items.map((it, i) => {
    const rows = it.sets.map((s, si) => ({ s, si })).filter(x => (x.s.type || 'work') !== 'warmup');
    const mateAfter = !!it.superset && !!items[i + 1] && items[i + 1].superset === it.superset;
    return { key: it._k, name: titleOf(it), word: liftWord(it.exerciseId, t.custom), sets: rows.map(x => setState(x.s)), on: i === focus,
      now: i === focus && si0 >= 0 ? rows.findIndex(x => x.si === si0) : -1, join: mateAfter, joined: !!it.superset };
  });

  // The warm-up, as weights, for the first set of a lift. Nothing to tick: a suggestion you act on.
  const ups = row0 && !work0.some(s => s.done) && !it0.sets.some(s => s.type === 'warmup') && kgNow > 0 && !body && specNowOf.unit !== 'pin'
    ? Training.warmupSets(kgNow, exNow, { count: it0.warmups }) : [];
  const warmLine = ups.length ? 'Warm up ' + ups.map(u => Training.toMachine(u.weightKg, specNowOf) + ' × ' + u.reps).join(', ') : null;
  const barLine = row0 && t.prefs.plateCalc !== false && exNow && Training.usesBar(exNow) && kgNow > 0 && specNowOf.unit !== 'pin' ? plateBarLine(kgNow, units) : null;
  const firstSentence = (s) => { const c = String(s || '').split(/(?<=[.!?])\s/)[0]; return c.length > 110 ? c.slice(0, 107).replace(/\s+\S*$/, '') + '…' : c; };
  const freshLift = !!row0 && !work0.some(s => s.done);
  const effort = leave0 == null ? null : leave0 > 0 ? 'leave ' + leave0 + ' in the tank' : 'to failure';

  /* THE STRIP. One thing at a time, most urgent first, so there is never a column of notices to read
     past: the rest you are in, a question about today, a question about this lift, what to know before
     the first set, and otherwise what you are up against. */
  const strip = (() => {
    if (!it0) return null;
    if (rest) {
      const u = undo && items.filter(x => x._k === undo.k)[0];
      const us = u && u.sets[undo.si];
      const planned = us ? planLeft(u, undo.si) : null;
      const over = restLeft <= 0;
      const asks = us && us.done && planned > 0;
      return (
        <>
          <div aria-hidden="true" className="absolute left-0 top-0" style={{ height: 4, background: 'var(--set-done)', transition: 'width 1s linear', width: (rest.seconds > 0 ? Math.max(0, Math.min(100, restLeft / rest.seconds * 100)) : 0) + '%' }} />
          <div className="flex items-center">
            <span className="num tl-clock" role="timer">{over ? 'Go' : fmtClock(restLeft)}</span>
            <span className="sr-only" aria-live="assertive">{over ? 'Rest over, next set' : ''}</span>
            <button type="button" className="tl-link" aria-label="Thirty seconds more rest" onClick={() => setRest(r => r && Object.assign({}, r, { endsAt: Math.max(Date.now(), r.endsAt) + 30000, seconds: r.seconds + 30, alerted: false }))}>+30 s</button>
            <button type="button" className="tl-link" style={{ paddingRight: 0 }} onClick={() => setRest(null)}>Skip rest</button>
          </div>
          {asks ? (
            <div className="flex items-center gap-2.5">
              <span className="flex-1 text-[13px]" style={{ lineHeight: '17px' }}>
                {undo.bump ? 'Too easy. Next set is ' + say(undo.bump, u.exerciseId) + '.'
                  : us.rir == null ? 'Reps you had left?' : us.rir < planned ? 'Closer than planned. Hold the weight.' : 'Right on plan.'}
              </span>
              <LeftScale value={us.rir == null ? null : Math.min(4, us.rir)} onPick={rate} />
            </div>
          ) : (
            <div>
              <p style={{ fontWeight: 600 }}>{undo && undo.k !== it0._k ? (partner && undo.k === partner._k ? 'Back to ' : 'Next: ') + titleOf(it0) : !row0 ? 'That was the last one.' : row0.optional ? 'One more is optional.' : row0.backOff ? 'Back-off set, 15% under your top set' : 'Same again' + (effort ? ', ' + effort : '') + '.'}</p>
              <small>{freshLift && warmLine ? warmLine : last0 ? 'Last time ' + say(lastKg, it0.exerciseId) + ' × ' + last0.reps : minsLeft > 0 ? 'About ' + minsLeft + ' min left' : ''}</small>
            </div>
          )}
        </>
      );
    }
    const ask = (text, yes, onYes, no, onNo) => (
      <>
        <p>{text}</p>
        <div className="flex justify-end" style={{ marginBottom: -8 }}>
          <button type="button" className="tl-link quiet" onClick={onNo}>{no}</button>
          <button type="button" className="tl-link" style={{ paddingRight: 0 }} onClick={onYes}>{yes}</button>
        </div>
      </>
    );
    if (adjust) {
      return ask(<><b>Readiness {readiness}.</b> {adjust.text}</>, adjust.action === 'trim' ? 'Trim it' : 'Ease off', () => {
        mutate(n => {
          (adjust.drop || []).slice().sort((a, b) => b.index - a.index).forEach(d => { n.splice(d.index, 1); });
          if (adjust.rirDelta) n.forEach(it => {
            if (it.target) it.target = Object.assign({}, it.target, { rir: Math.min(5, (it.target.rir || 2) + adjust.rirDelta) });
            it.sets.forEach(s => { if (s.targetRir != null) s.targetRir = Math.min(5, s.targetRir + adjust.rirDelta); });
          });
        });
        showToast && showToast(adjust.action === 'trim' ? 'Session trimmed for today.' : 'Session eased off for today.');
        setAdjust(null);
      }, 'Run as written', () => setAdjust(null));
    }
    if (unavailable.length > 0) {
      return ask(<><b>Not at {gym ? gym.name : 'this gym'}:</b> {unavailable.map(u => (Training.byId(u.exerciseId, t.custom) || {}).name).filter(Boolean).join(', ')}.</>, 'Swap them', () => {
        mutate(n => { unavailable.forEach(u => { if (u.alt && n[u.index]) n[u.index] = replacedRow(n[u.index], u.alt); }); });
        showToast && showToast('Swapped for what is here.');
        setUnavailable([]);
      }, 'Leave them', () => setUnavailable([]));
    }
    if (askKit) return null;
    // Which lift, then which machine for it.
    if (it0.choice && !it0.slot && freshLift) {
      return <><p>The plan gives you a choice.</p><ChoiceToggle item={it0} custom={t.custom} onPick={(id) => pickChoice(focus, id)} locked={false} /></>;
    }
    if (!past && row0 && !row0.done && block && !stationDone[it0._k] && !setupOf(it0.exerciseId) && Training.stationAsks(block, it0, gym, t.custom, t.prefs.stationSkips)) {
      return ask(<><b>Which machine here?</b> Pick the exact one, so your numbers stay on the same machine. Asked once.</>, 'Pick my machine', () => setStationFor(focus), 'No particular one', () => pickStation(focus, null));
    }
    if (it0.note && it0.swap) return ask(it0.note, 'Change it', () => setSwapping(focus), 'Keep it', () => mutate(n => { n[focus].swap = null; }));
    if (liftDone && !sel0) {
      const line = soFarLine(work0, kg => wStr(kg, it0.exerciseId));
      return <><p>{line ? line.text.replace(' so far', '').replace(' so far', '') : work0.length > 1 ? 'All ' + work0.length + ' sets logged.' : 'Set logged.'}</p><small>Tap a set above to change it.</small></>;
    }
    const rows = [];
    let head = null;
    if (freshLift) {
      const setup = setupOf(it0.exerciseId);
      const intro = style.toFailure && tgt0 && (tgt0.rirLast == null ? tgt0.rir : tgt0.rirLast) > 0;
      head = partner && undo && undo.k === partner._k ? 'Straight in, no rest. You rest after this one.'
        : session && session.deload ? 'Deload week. Same weight, half the work, plenty left in the tank.'
        : it0.note || (it0.planNote ? firstSentence(it0.planNote) : null)
        || (exNow && Training.cueFor(it0.exerciseId, t.custom) ? firstSentence(Training.cueFor(it0.exerciseId, t.custom)) : null)
        || (intro ? 'Intro week. Leave a little on the last set.' : null);
      if (setup) rows.push('Setup: ' + setup);
      if (warmLine) rows.push(warmLine);
      if (!last0) {
        const ref = Training.lastReference(t.logs, it0.exerciseId, today, t.custom);
        if (ref && ref.borrowed) rows.push('New to this one. On ' + ((Training.byId(ref.fromId, t.custom) || {}).name || 'the plain version').toLowerCase() + ' you did ' + wStr(ref.best.weightKg, it0.exerciseId) + ' × ' + ref.best.repsAtBest);
      }
    } else if (it0.technique && si0 === it0.sets.length - 1 && !row0.done) {
      head = 'Last set: ' + it0.technique;
    } else if (row0.backOff && !row0.done) {
      head = 'Back-off set, 15% under your top set.';
    } else if (row0.optional) {
      head = 'Optional. Do it if you have another one in you.';
    } else {
      head = sel0 && row0.done ? 'Put the weight right, then tap the reps.' : partner ? 'Paired with ' + titleOf(partner) + '.' : 'Ready when you are.';
    }
    if (barLine) rows.push(barLine.charAt(0).toUpperCase() + barLine.slice(1));
    if (!head && !rows.length) head = 'Pick a weight you know you can do.';
    return (
      <div className="flex items-center gap-3">
        <SessionBuddy db={db} pattern={exNow && exNow.pattern} trigger={lift.n} big />
        <div className="min-w-0 flex-1 flex flex-col gap-1">
          {head && <p className="line-clamp-3">{head}</p>}
          {rows.slice(0, 2).map((r, i) => <small key={i}>{r}</small>)}
        </div>
      </div>
    );
  })();

  const logged = undo && !sel0 && items.filter(x => x._k === undo.k)[0];
  const loggedRow = logged && logged.sets[undo.si];
  const padTitle = sel0 && row0 ? (row0.done ? 'Change set ' + nth : 'Set ' + nth)
    : needsWeight ? 'Set the weight first'
    : loggedRow && loggedRow.done && rest ? (loggedRow.pr ? 'New best · ' : 'Logged ') + num(loggedRow.weightKg, logged.exerciseId) + ' × ' + loggedRow.reps
    : 'Tap the reps you got';
  // What the colours on the pad mean, said where they are.
  const padHint = needsWeight ? null : sel0 && row0 && row0.done ? 'Gold is what you logged' : gold ? (kgNow > (lastKg || 0) + 0.01 && lastKg > 0 ? 'Gold is as good as last time' : 'Gold matches last time') : 'Outlined is what the plan asks';
  const gone = it0 && items[focus];

  return (
    <div className="tl fade-in">
      <div className="tl-head">
        <button type="button" onClick={onExit} aria-label={past ? 'Back. Changes are saved' : 'Back to Train. The session keeps running'}><Icon.arrow_left width="24" /><span>Train</span></button>
        <button type="button" onClick={() => setListOpen(true)} disabled={!items.length} aria-label={'Every lift in this session. ' + doneSets + ' of ' + totalSets + ' sets done'}
          className="flex-1 min-w-0 text-[13px]" style={{ color: 'var(--muted)' }}>
          <span className="block truncate text-[15px]" style={{ color: 'var(--text)', fontWeight: 600, lineHeight: '18px' }}>{past ? 'Editing ' + relativeDay(dateISO, today).toLowerCase() : name}</span>
          <span className="block tnum" style={{ lineHeight: '16px' }}>{doneSets} of {totalSets} sets done</span>
        </button>
        <button type="button" onClick={() => setMenuOpen(it0 ? focus : 'session')} aria-label="Options for this lift and the session"><span>Options</span></button>
      </div>

      {items.length === 0 && (
        <div className="flex-1 flex flex-col justify-center gap-4 text-center">
          <div>
            <h1 className="tl-name" style={{ display: 'block' }}>Nothing in it yet</h1>
            <p className="text-[15px] mt-1" style={{ color: 'var(--muted)' }}>Add what you are about to do. Next time it comes back with your weights in.</p>
          </div>
          <Btn onClick={() => setPicking(true)}>Add the first lift</Btn>
        </div>
      )}

      {it0 && (
        <>
          <SetStack cols={cols} onPick={goTo} area={room} />
          <div style={{ marginTop: 'var(--tl-gap)' }}>
            <div className="tl-where"><span>Lift {focus + 1} of {items.length}</span><button type="button" className="hit" onClick={() => setListOpen(true)}>See all lifts</button></div>
            <h1 className="tl-name">{titleOf(it0)}</h1>
            {askKit ? <div className="tl-aim">Pick your kit first</div> : (
              <button type="button" className="tl-aim hit" disabled={!tgt0} onClick={() => openTarget(focus)}
                aria-label={'Change sets and reps, now ' + work0.length + ' sets of ' + (tgt0 ? Training.repLabel(tgt0).replace('-', ' to ') : '') + ' reps'}>
                {liftDone && !row0 ? (work0.length > 1 ? 'All ' + work0.length + ' sets' : 'One set') + ' logged'
                  : typeName && typeName.v !== 'work' ? <><b>{typeName.full}</b>{row0.targetReps && row0.type === 'warmup' ? ' · ' + row0.targetReps + ' reps' : ''}</>
                  : <>{row0 && row0.optional ? 'Optional set ' + nth : 'Set ' + nth + ' of ' + work0.length} · aim for {tgt0 ? Training.repLabel(tgt0).replace('-', '–') : lo + '–' + hi} reps{exNow && exNow.unilateral ? ' each side' : ''}{effort && <>, <b>{effort}</b></>}</>}
              </button>
            )}
            {under && <div className="tl-under text-[13px]" style={{ color: 'var(--muted)' }}>{under}</div>}
          </div>

          {!askKit && (
            <div className="tl-slots">
              {it0.sets.map((s, si) => {
                const st = setState(s), wn = it0.sets.slice(0, si + 1).filter(x => (x.type || 'work') !== 'warmup').length;
                const warm = s.type === 'warmup';
                const lt = s.lastTime && +s.lastTime.reps > 0 ? s.lastTime : null;
                const top = s.done ? (s.pr ? 'New best' : warm ? 'Warm-up' : 'Set ' + wn) : warm ? 'Warm-up' : s.optional ? 'Optional' : 'Set ' + wn;
                const val = s.done ? num(s.weightKg, it0.exerciseId) + ' × ' + (s.reps == null ? '–' : s.reps)
                  : warm ? num(s.weightKg, it0.exerciseId) + ' × ' + (s.targetReps || '') : lt ? num(lt.weightKg, it0.exerciseId) + ' × ' + lt.reps : tgt0 ? Training.repLabel(tgt0).replace('-', '–') : '–';
                return (
                  <button key={s.id || si} type="button" className={si === si0 ? 'on' : ''} aria-pressed={si === si0}
                    onClick={() => { setShift(0); setSel(si === si0 && sel0 ? null : { k: it0._k, si }); }}
                    aria-label={'Set ' + (si + 1) + (s.done ? ', ' + val + '. Change it' : lt ? ', last time ' + val : '')}>
                    <small>{top}</small>
                    <span style={s.done ? { color: st === 'up' ? 'var(--good-ink)' : 'var(--text)', fontWeight: 700 } : lt && !warm ? { fontSize: 13 } : null}>{!s.done && lt && !warm ? 'last ' : ''}{val}</span>
                  </button>
                );
              })}
            </div>
          )}

          {askKit && gone && (() => {
            const sl = Training.slotOf(it0.slot.key);
            const eq = gym ? Training.gymEquipment(gym).equipment : null;
            return (
              <div className="mt-4">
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

          {row0 && !askKit && (
            <WeightDial key={it0._k + ':' + si0} value={Training.toMachine(kgNow, specNowOf)} step={specNowOf.explicit ? specNowOf.step : Training.round(units === 'lb' ? Training.loadUnit(exNow, null, 0) * 2.20462 : Training.loadUnit(exNow, null, lastKg || kgNow), 1)} unit={body ? (kgNow ? unit : 'bodyweight') : unit}
              prefix={body ? (kgNow < 0 ? '−' : '+') : null} floor={body ? -200 : 0}
              last={last0 ? Training.toMachine(lastKg, specNowOf) : null}
              onSet={(v) => setField(focus, si0, 'weightKg', Training.fromMachine(v, specNowOf))} />
          )}
          {strip && <div className="tl-strip" style={rest ? { background: 'var(--sunk)' } : null}>{strip}</div>}

          {/* The way through the session, by name. Both sides stay put, so it is learned once. */}
          {(row0 || askKit) && items.length > 1 && (
            <nav className="tl-nav" aria-label="Lifts either side of this one">
              <button type="button" disabled={focus === 0} onClick={() => goTo(focus - 1)} aria-label={focus > 0 ? 'Previous lift: ' + titleOf(items[focus - 1]) : 'This is the first lift'}><Icon.chevron width="16" style={{ transform: 'scaleX(-1)' }} /><span>Previous</span></button>
              {items[focus + 1] ? (
                <button type="button" className="next" onClick={() => goTo(focus + 1)} aria-label={'Next lift: ' + titleOf(items[focus + 1])}>
                  <span className="min-w-0"><small>Next lift</small><span className="block truncate">{titleOf(items[focus + 1])}</span></span><Icon.chevron width="16" /></button>
              ) : <span className="next last">This is the last lift</span>}
            </nav>
          )}

          {!askKit && (
            <div className="tl-foot">
              {row0 ? (
                <>
                  <div className="tl-padhead">
                    <span className="text-[15px] truncate" style={{ fontWeight: 700, color: loggedRow && loggedRow.pr && rest && !sel0 ? 'var(--good-ink)' : undefined }} aria-live="polite">{padTitle}{padHint && <small>{padHint}</small>}</span>
                    <div className="flex items-center shrink-0">
                      {needsWeight ? <button type="button" className="tl-link" style={{ paddingRight: 0 }} onClick={() => setNoWeight(m => Object.assign({}, m, { [it0._k]: true }))}>No weight used</button> : (
                        <>
                          {sel0 && row0.done && <button type="button" className="tl-link" onClick={() => untick(focus, si0)}>Not done</button>}
                          {sel0 && !row0.done && <button type="button" className="tl-link" onClick={() => setSel(null)}>Cancel</button>}
                          {!sel0 && row0.optional && nextIi >= 0 && <button type="button" className="tl-link" onClick={() => goTo(nextIi)}>Skip it</button>}
                          {undo && !sel0 && !row0.optional && <button type="button" className="tl-link" onClick={undoLog} aria-label="Undo the last set">Undo</button>}
                          <button type="button" className="tl-link quiet" disabled={from <= 1} style={from <= 1 ? { opacity: 0.4 } : null} onClick={() => setShift(s => s - Math.min(jump, from - 1))} aria-label="Fewer: show lower reps">{from > 2 ? '1–' + (from - 1) : '1'}</button>
                          <button type="button" className="tl-link quiet" style={{ paddingRight: 0 }} onClick={() => setShift(s => s + jump)} aria-label="More: show higher reps">{from + 10}+</button>
                        </>
                      )}
                    </div>
                  </div>
                  <RepPad lo={lo} hi={hi} from={from} gold={row0.done ? +row0.reps : gold} disabled={needsWeight} onLog={logSet} what={say(kgNow, it0.exerciseId)} />
                </>
              ) : (
                <div className="flex flex-col gap-2.5 pt-3">
                  <div className="flex justify-between">
                    <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => addSet(focus)}>Add a set</button>
                    {undo && <button type="button" className="tl-link" onClick={undoLog} aria-label="Undo the last set">Undo</button>}
                    <button type="button" className="tl-link" style={{ paddingRight: 0 }} onClick={() => setPicking(true)}>Add a lift</button>
                  </div>
                  {nextIi >= 0
                    ? <Btn style={{ minHeight: 56 }} onClick={() => goTo(nextIi)}>Next: {titleOf(items[nextIi])}</Btn>
                    : <Btn style={{ minHeight: 56 }} onClick={finish}>{past ? 'Save and close' : 'That is every set. Finish'}</Btn>}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {listOpen && (
        <Sheet title={name} onClose={() => setListOpen(false)}>
          <OptionRows onClose={() => setListOpen(false)} rows={items.map((it, i) => {
            const w = it.sets.filter(isWorkRow), d = w.filter(s => s.done);
            return { label: (i + 1) + '. ' + titleOf(it), on: i === focus, mark: i === focus ? 'You are here' : w.length && d.length === w.length ? 'Done' : d.length ? 'Started' : null, onClick: () => goTo(i),
              sub: d.length ? (d.length < w.length ? d.length + ' of ' + w.length + ' sets · ' : '') + setsSummary(d, kg => wStr(kg, it.exerciseId))
                : Training.setsLabel({ sets: w.length, setsOptional: it.sets.filter(x => x.optional && !x.done).length }) + ' × ' + (it.target ? Training.repLabel(it.target).replace('-', '–') : '–') + (it.superset ? ' · paired' : '') };
          }).concat({ label: 'Add a lift', sub: 'Something that is not in the plan', onClick: () => setPicking(true) })} />
        </Sheet>
      )}
      {menuOpen != null && (menuOpen === 'session' || items[menuOpen]) && renderMenu()}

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
      {noteOpen && (
        <ActionSheet kicker="Note" title={(Training.byId(noteOpen, t.custom) || {}).name} onClose={() => setNoteOpen(null)}
          actions={[{ label: 'Done', onClick: () => setNoteOpen(null) }]}>
          <textarea value={exNotes[noteOpen] || ''} onChange={e => setExNote(noteOpen, e.target.value)} rows={3} autoFocus aria-label="Note for this lift"
            placeholder="How it felt, what to change next time" className="w-full px-3 py-3 text-[15px]" style={{ border: '2px solid var(--border)', background: 'var(--surface2)', color: 'var(--text)' }} />
        </ActionSheet>
      )}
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
function SessionBuddy({ db, pattern, trigger, big }) {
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
      style={big ? { width: 48, height: 48, lineHeight: 0 } : { width: 30, height: 30, lineHeight: 0, background: 'var(--cardhead-bg)', border: '2px solid var(--border)' }}>
      <SpriteSheet key={anim + ':' + rep} palette={palette} species={species} group="base" anim={anim}
        px={big ? 2 : 1.1} fps={playing ? 9 : BUDDY_IDLE_FPS} loop={!playing}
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
        <Row icon={<Icon.cam width="24" />} title={'Photograph it' + tasteSuffix('machine_scan')} sub="Its maker and lift, named for you" onClick={() => setScanning(true)} />
        <Row title="New machine" sub="Its brand, and how its weight reads, so the numbers are honest" onClick={() => setAdding(true)} />
        {library.length > 0 && library.slice(0, 4).map(ex => (
          <Row key={ex.id} title={ex.name} sub={mark(ex.id) || 'A standard version'} onClick={() => onPick(ex.id)} />
        ))}
        <Row title="Search everything" sub="Any movement or machine you have saved" onClick={() => setSearching(true)} />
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