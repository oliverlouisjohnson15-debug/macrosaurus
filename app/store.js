/*
 * store.js, Local-first repository (localStorage).
 * This is the swap point: replace these methods with a Supabase-backed
 * implementation later and the UI does not change. See PLAN.md §7 & §9.
 * Everything is namespaced by user_id (a fixed 'local' user for now).
 */
(function (root) {
  'use strict';

  var KEY = 'macrosaurus:v1';
  var USER = 'local';

  // LOCAL calendar date (not UTC) so entries land on the user's actual day.
  function isoOf(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function todayISO() { return isoOf(new Date()); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function shiftISO(iso, delta) { var t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + delta); return t.toISOString().slice(0, 10); }
  // The engine, resolved lazily: in the bundle it is the block above this one, and under node the
  // store is required on its own. Never at load time, so neither order can leave it undefined.
  function engine() {
    if (root.Engine) return root.Engine;
    try { return typeof require === 'function' ? require('./engine.js') : null; } catch (e) { return null; }
  }
  // The quantity module, resolved the same lazy way: in the bundle its block comes AFTER this one,
  // so a load-time reference would be undefined. It owns the one Atwater sum the whole app shares.
  function quantity() {
    if (root.Quantity) return root.Quantity;
    try { return typeof require === 'function' ? require('./quantity.js') : null; } catch (e) { return null; }
  }
  function atwater(m) {
    var Q = quantity();
    if (Q) return Q.atwater(m);
    return Math.round((+m.protein || 0) * 4 + (+m.carbs || 0) * 4 + (+m.fat || 0) * 9 + (+m.fiber || 0) * 2);
  }

  // Profile-level defaults (profile is null in defaultState, so it needs its own
  // backfill map for deep-merge migration of nested settings).
  var PROFILE_DEFAULTS = {
    // OFF unless you ask for it. Evening out is a real feature, but it is the only thing in the app
    // that can move a day off the number you agreed at your check-in, and it was arriving switched
    // on: you settle on 2,135, eat 186 over on the Monday, and every day for the rest of the week
    // quietly reads 2,104 for a reason nothing on the Today screen mentions. Somebody who wants the
    // week to balance itself can turn it on in Weekly shape; nobody should have to go looking for
    // why their goal is not their goal. Existing profiles keep whatever they already have - this map
    // only fills in what is missing (see deepDefaults).
    carryover: { enabled: false, mode: 'dispersed', capKcal: 400 },
    cycling: { enabled: false, highDays: [], lowDays: [], deltaPct: 0.15 },
    cyclingHistory: [],     // dated record of the high/low plan: [{ effective_date, enabled, highDays, lowDays, deltaPct }],
                            // ascending, effective_date null = since the beginning. A day is always
                            // composed against the plan in force ON it, so editing the plan today
                            // cannot restate days already eaten (see Engine.cyclingOn).
    program_mode: 'collaborative',
    proteinGPerKgLBM: 2.0,
    trackingLane: 'balance',
    newToTracking: false,   // set at onboarding; true = the buddy runs its teaching curriculum
    lessonState: { seen: [], lastAck: null }, // curriculum progress: lesson keys learnt + last ack date
    readAckDate: null,      // ISO date the buddy's morning read was dismissed, so it shows once a day
    insightAckDate: null,   // ISO date the buddy's fortnight insight was answered, so it says it once a day
    insightSeen: {},        // insight key -> ISO date last shown, so the same finding does not open every morning
    greetedDate: null,      // ISO date the buddy last greeted an arrival (wave/wake/yawn), so the
                            // hello happens once a day and not on every render or tab switch
    premiumSince: null,     // ISO date the current Premium run began; null while free. Bounds how far
                            // back food-quality scoring will fill in missing nutrients, so nothing
                            // logged as a free user is ever rewritten (see useNutrientBackfill).
  };

  // Recursively fill in any keys missing from `target` using `defaults`,
  // without overwriting values the user already has. Arrays are treated as leaves.
  function deepDefaults(target, defaults) {
    if (Array.isArray(defaults)) return target === undefined ? defaults : target;
    if (defaults && typeof defaults === 'object') {
      var out = (target && typeof target === 'object' && !Array.isArray(target)) ? target : {};
      for (var k in defaults) { if (Object.prototype.hasOwnProperty.call(defaults, k)) out[k] = deepDefaults(out[k], defaults[k]); }
      return out;
    }
    return target === undefined ? defaults : target;
  }

  // Self-heal calories that were logged clearly higher than their macros can account for (the classic
  // scan/entry-slip signature, e.g. a whole-pot calorie figure paired with a single serving of macros).
  // We only touch gross mismatches (>25% AND >40 kcal over Atwater) and never alcohol, so accurate
  // labels and sugar-free items (where calories legitimately sit below the macro maths) are left alone.
  // Fibre is part of the maths at 2 kcal/g, because UK labels declare carbohydrate excluding fibre:
  // without that term a high-fibre food reads as 2 kcal/g "unaccounted for" and could be healed DOWN
  // to a figure lower than its own label. Snapping to the Atwater sum restores a consistent value.
  function healMacro(m, isAlcohol) {
    if (!m || isAlcohol) return;
    var kcal = +m.kcal || 0;
    var atw = atwater(m);
    if (atw > 0 && kcal > atw * 1.25 + 40) m.kcal = Math.round(atw);
  }
  function healMacros(s) {
    (s.log_entries || []).forEach(function (e) { healMacro(e.computed_macros, e.is_alcohol); });
    (s.foods || []).forEach(function (f) { healMacro(f.macros, f.is_alcohol); });
    (s.saved_meals || []).forEach(function (sm) { (sm.items || []).forEach(function (it) { healMacro(it.macros, it.is_alcohol); }); });
    return s;
  }

  // Bring any loaded/older state up to the current shape.
  function migrate(state) {
    var s = deepDefaults(state ? JSON.parse(JSON.stringify(state)) : {}, defaultState());
    if (s.profile) s.profile = deepDefaults(s.profile, PROFILE_DEFAULTS);
    // Macrodex removal: strip the retired collection/catch state from existing users on load, so it
    // can't linger, resurface through a merge, or be read by code that no longer expects it. Keep
    // items (Fight trophies), game_awards (badge idempotency), amber_ledger, fight and buddy.
    ['catch_log', 'dex_boost', 'sleepDex', 'primed', 'eggs', 'breakthrough'].forEach(function (k) { delete s[k]; });
    // Bring-your-own-key removal. Every AI call has gone through the server-side proxy on the app's
    // own key for a while (see aiRequest), so this field stopped being read long before it stopped
    // being stored, and what it stored was a real API key sitting in plain text in synced state and
    // in every device's IndexedDB. Strip it on load, from the profile and from the top level an
    // older resetAll copied it to, so it leaves each device the first time the app opens.
    delete s.aiKey;
    if (s.profile) delete s.profile.aiKey;
    // Evening out arrives OFF now (see PROFILE_DEFAULTS), but it used to arrive ON, so every account
    // set up before this is carrying a setting nobody chose. It is the only thing in the app that can
    // put a number in front of you that is not the one your check-in agreed: one Monday eaten 186 kcal
    // over and every day for the rest of the week reads 2,104 against a 2,135 target, with nothing on
    // the Today screen saying why. Turned off once, on the next load, and stamped so it can never run
    // twice - anyone who wants the week to balance itself turns it back on in Weekly shape, and the
    // stamp is what makes that choice stick. Nothing already eaten moves: the ledger only ever shaped
    // days still ahead.
    if (s.profile && !s.profile.carryoverDefaultCleared) {
      s.profile.carryoverDefaultCleared = true;
      if (s.profile.carryover) s.profile.carryover.enabled = false;
    }
    // Back-fill the high/low plan history for state saved before the plan was dated. With no
    // history there is nothing for a day to be read against but the plan as it stands NOW, so a
    // plan set today reshapes every day already eaten: exactly what the history exists to stop.
    // What the old state does record is cyclingChangedAt, the day the plan last changed, and that
    // is enough to know the current shape did NOT run before it. Those earlier days are therefore
    // written down as having no shape at all, the base target they were planned around, rather than
    // being handed a shape invented after the fact; the shape we do have runs from the change date.
    // A plan that has never been changed has always been the plan, so it back-fills as a single
    // open-start entry, which is what the app already assumed. Nothing is invented either way, and
    // both leave a record for later changes to date themselves against.
    if (s.profile && s.profile.cycling && !(s.profile.cyclingHistory || []).length) {
      var cy = s.profile.cycling;
      var pct = +cy.deltaPct || 0.15;
      var known = function (from) { return { effective_date: from, enabled: !!cy.enabled, highDays: (cy.highDays || []).slice(), lowDays: (cy.lowDays || []).slice(), deltaPct: pct, lowPct: cy.lowPct == null ? undefined : +cy.lowPct, lowFatShare: +cy.lowFatShare || 0, levels: cy.levels ? Object.assign({}, cy.levels) : undefined, bigPct: cy.bigPct == null ? undefined : +cy.bigPct, flex: cy.flex ? true : undefined, adj: cy.adj ? Object.assign({}, cy.adj) : undefined, keepDays: cy.keepDays ? cy.keepDays.slice() : undefined }; };
      s.profile.cyclingHistory = s.profile.cyclingChangedAt
        ? [{ effective_date: null, enabled: false, highDays: [], lowDays: [], deltaPct: pct }, known(s.profile.cyclingChangedAt)]
        : [known(null)];
    }
    // A plan history carrying a change from a clock that ran ahead keeps that stale plan in force
    // from its date onward, whatever was chosen since (see Engine.cyclingHistoryTidy).
    if (s.profile && (s.profile.cyclingHistory || []).length && engine()) {
      s.profile.cyclingHistory = engine().cyclingHistoryTidy(s.profile.cyclingHistory);
    }
    /* Saved gyms with the same name are the same gym, as far as anybody reading the list can tell.
     *
     * Leaving "Call it" blank when you save a gym names it after its KIND, so a second unnamed
     * commercial gym was also called "Bodybuilding gym", and a seventh was too. Nothing else on a
     * commercial gym's record differs from another's - no bench flag, no kit list - so once the names
     * matched there was nothing left to tell them apart, not in settings and not in the picker that
     * asks which one you are standing in. `uniqueGymName` stops new ones colliding; this settles the
     * ones already saved, once, on the next load.
     *
     * Only ever adds a number to a DUPLICATE, and only from the second one on: the first keeps the
     * name it had, a gym you named yourself is untouched unless you gave two of them the same name,
     * and nothing is deleted or merged - two gyms really might both be called "Home". Renaming is a
     * label change; ids, equipment and `currentGymId` are not touched, so nothing that points at a
     * gym stops pointing at it. */
    var gymList = (s.training && s.training.gyms) || [];
    if (gymList.length > 1) {
      var seenNames = {};
      gymList.forEach(function (g) {
        if (!g) return;
        var nm = (g.name || '').trim();
        if (!nm) return;
        var key = nm.toLowerCase();
        if (!seenNames[key]) { seenNames[key] = 1; return; }
        var n = seenNames[key] + 1;
        while (seenNames[(nm + ' ' + n).toLowerCase()]) n++;
        seenNames[key] = n;
        g.name = nm + ' ' + n;
        seenNames[g.name.toLowerCase()] = 1;
      });
    }
    /* Alberto Nuñez's "Seated Anterior Delt Press" shipped as a seated BARBELL press. His sheet names
     * no kit for it, the preview shows only his name, and the seated press people run it as is the
     * dumbbell one, so a block started from it turned a line you read as dumbbells into a barbell the
     * moment you began. The programme now writes the dumbbell press (barbell kept as a substitution);
     * this moves blocks already running onto it, once. Only lines still on the plan's own movement:
     * one you swapped by hand (`baseExerciseId` without `gymMapped`) is your answer and is left alone,
     * and logs keep the movement they were done on. */
    ((s.training && s.training.blocks) || []).forEach(function (b) {
      var ref = b && b.sourceRef;
      if (!ref || ref.kind !== 'programme' || String(ref.name || '').indexOf('an4') !== 0) return;
      (b.sessions || []).forEach(function (sess) {
        (sess.exercises || []).forEach(function (e) {
          if (!e || e.sourceName !== 'Seated Anterior Delt Press' || e.exerciseId !== 'seated_bb_ohp') return;
          if (e.baseExerciseId && !e.gymMapped) return;
          e.exerciseId = 'db_ohp';
          e.alts = ['seated_bb_ohp', 'machine_ohp', 'seated_machine_press'];
        });
      });
    });
    /* A session already open when the press moved to dumbbells was left holding the old line's
     * empty rows next to the sets done on the new one: three ticked dumbbell sets and three blank
     * rows, one of them still the barbell press, so the line read as half done. On that line only,
     * once the dumbbell press has sets in: a blank barbell row is dropped, and blank rows past the
     * line's set count are dropped. A ticked set, or a row with a number in it, is never touched.
     * Runs on every load (and every merge goes through here), so a synced copy cannot bring them back. */
    /* A line swapped to another movement mid-session leaves the old movement's blank rows behind,
     * and a sync (which unions sets by id, so it can never drop a ticked one) brings them back even
     * after the session let them go. On any line where sets are ticked, a blank row - not ticked, no
     * weight, no reps - of a movement nothing on that line was ticked on is a leftover, and goes.
     * Runs on every load and every merge, so the old copy cannot resurrect it. */
    ((s.training && s.training.logs) || []).forEach(function (l) {
      if (!l || !Array.isArray(l.sets) || !l.sets.length) return;
      // When a set row was made: its id is 's' + trainUid(), and trainUid() opens with the clock.
      var made = function (id) { return typeof id === 'string' && id.indexOf('st') === 0 ? (parseInt(id.slice(2, 10), 36) || 0) : 0; };
      var doneOn = {};
      l.sets.forEach(function (x) { if (x && x.itemId && x.done) (doneOn[x.itemId] = doneOn[x.itemId] || []).push(x); });
      if (!Object.keys(doneOn).length) return;
      l.sets = l.sets.filter(function (x) {
        if (!x || !x.itemId || !doneOn[x.itemId] || x.done || +x.reps > 0 || +x.weightKg > 0) return true;
        var ticked = doneOn[x.itemId];
        if (ticked.some(function (y) { return y.exerciseId === x.exerciseId; })) return true;
        // Only a row OLDER than the ticked sets of what replaced it. A swap made after a set was in
        // ("one on the barbell, the rest on dumbbells") writes its blank rows after that set, and
        // those are the sets still to do.
        var t = made(x.id);
        return !(t && ticked.some(function (y) { return made(y.id) > t; }));
      });
    });
    var an4Blocks = {};
    ((s.training && s.training.blocks) || []).forEach(function (b) {
      if (b && b.sourceRef && b.sourceRef.kind === 'programme' && String(b.sourceRef.name || '').indexOf('an4') === 0) an4Blocks[b.id] = b;
    });
    ((s.training && s.training.logs) || []).forEach(function (l) {
      if (!l || !an4Blocks[l.blockId] || !Array.isArray(l.sets)) return;
      var items = {};
      l.sets.forEach(function (x) { if (x && /_seated_bb_ohp_\d+_\d+_w\d+$/.test(x.itemId || '')) (items[x.itemId] = items[x.itemId] || []).push(x); });
      Object.keys(items).forEach(function (itemId) {
        var rows = items[itemId];
        var blank = function (x) { return !x.done && !(+x.reps > 0) && !(+x.weightKg > 0); };
        if (!rows.some(function (x) { return x.done && x.exerciseId === 'db_ohp'; })) return;
        var drop = {};
        rows.forEach(function (x) { if (blank(x) && x.exerciseId === 'seated_bb_ohp') drop[x.id] = 1; });
        var target = 3;
        (an4Blocks[l.blockId].template || an4Blocks[l.blockId].sessions || []).forEach(function (sess) {
          (sess.exercises || []).forEach(function (e) { if (e && e.id === itemId && e.target && e.target.sets) target = e.target.sets; });
        });
        var kept = rows.filter(function (x) { return !drop[x.id] && (x.type || 'work') === 'work'; }).length;
        for (var i = rows.length - 1; i >= 0 && kept > target; i--) {
          var x = rows[i];
          if (!drop[x.id] && blank(x) && (x.type || 'work') === 'work') { drop[x.id] = 1; kept--; }
        }
        if (Object.keys(drop).length) l.sets = l.sets.filter(function (x) { return !(x && x.id && drop[x.id]); });
      });
    });
    /* His sissy squat is written "reps to max" (1+, as many as there are). It shipped as 8-15 with a
     * note saying the range was ours; it now ships as he wrote it (`maxReps`). Blocks already running
     * take it once: only a line still exactly as shipped, so a range you set yourself is left. */
    var OURS = ' Written as reps to failure; the 8-15 range is ours, as a guide.';
    ((s.training && s.training.blocks) || []).forEach(function (b) {
      var ref = b && b.sourceRef;
      if (!ref || ref.kind !== 'programme' || String(ref.name || '').indexOf('an4') !== 0) return;
      [].concat(b.sessions || [], b.template || []).forEach(function (sess) {
        (sess && sess.exercises || []).forEach(function (e) {
          if (!e || e.sourceName !== 'Sissy Squat' || !e.target || e.target.maxReps) return;
          if (e.target.repLow !== 8 || e.target.repHigh !== 15) return;
          e.target = Object.assign({}, e.target, { repLow: 1, repHigh: null, maxReps: true });
          if (typeof e.planNote === 'string') e.planNote = e.planNote.replace(OURS, '').replace(OURS.trim(), '');
        });
      });
    });
    /* His four versions are named as Boostcamp names them ("Arms and Delts Dominant"), and a block is
     * named for the family and the version (Training.programmeBlock). Blocks started under the old
     * short names ("· Arms & delts") take the new one, once; a name you typed yourself is left. */
    var AN4_NAMES = { an4_arms: ['Arms & delts', 'Arms and Delts Dominant'], an4_chest: ['Chest & back', 'Chest and Back Dominant'],
      an4_quad: ['Quads', 'Quad Dominant'], an4_glute: ['Glutes & hams', 'Glute-Ham Dominant'] };
    ((s.training && s.training.blocks) || []).forEach(function (b) {
      var ref = b && b.sourceRef;
      var nm = ref && ref.kind === 'programme' && AN4_NAMES[ref.name];
      if (nm && b.name === 'Alberto Nuñez Upper/Lower · ' + nm[0]) b.name = 'Alberto Nuñez Upper/Lower · ' + nm[1];
    });
    // A back-filled change lands mid-window exactly as a live one does, and owes that window the same
    // rebalance (see Engine.cyclingSpread). The back-fill above cannot write one: it recovers the
    // shape of the plan, not what the change owed, so the entry it leaves is the only one the app can
    // produce with no rebalance on it at all. Without one the week keeps the change's overshoot, the
    // days already eaten stay flat, every day from the change on takes the new shape, and the window
    // no longer nets to the base target, so the days after a high day never come back down as far as
    // they should. Settle it here, on the newest dated entry, the only one whose window can still be
    // running. An edit made in the app always records its own spread (see pendingCyclingChange), so
    // `spreadKcal` missing entirely is what marks a back-filled entry, and writing a number, 0
    // included, is what stops this running again on the next load.
    var cycHist = (s.profile && s.profile.cyclingHistory) || [];
    var newest = cycHist.length ? cycHist[cycHist.length - 1] : null;
    if (newest && newest.effective_date && !('spreadKcal' in newest)) {
      var E = engine();
      var lastTarget = (s.targets && s.targets.length) ? s.targets[s.targets.length - 1] : null;
      if (E && lastTarget && lastTarget.kcal) {
        // The same window the app's own edit uses: this check-in's, never more than seven days back.
        // cyclingSpread is neutral by construction for a change on or before the window start, or
        // past its end, so a plan last changed in an older window settles at 0 and moves nothing.
        var today = todayISO();
        var floorISO = shiftISO(today, -6);
        var ws = (s.last_checkin && s.last_checkin > floorISO) ? s.last_checkin : floorISO;
        // Settled from TODAY, not from the change: the days between the two have already been
        // eaten, and a rebalance worked out after the fact must not reach back and restate them.
        // What is left carries the whole of it.
        var sp = E.cyclingSpread({
          cycling: s.profile.cycling, cyclingHistory: cycHist, changeDate: newest.effective_date,
          settleFrom: today, windowStart: ws, baseKcal: lastTarget.kcal, floorKcal: E.kcalFloor(s.profile),
        });
        newest.spreadKcal = sp.spreadKcal;
        newest.spreadFrom = sp.from;
        newest.spreadUntil = sp.until;
      }
    }
    // The rate you ANSWERED beats the preset's guess (see WeekAheadFlow). Windows written before that
    // carry the preset's `hold` next to an explicit rate, and Engine.planRate reads hold FIRST, so a
    // window declared as "Training block" (hold by default) and then answered "full 0.9 kg, no
    // change" ran at maintenance - while the What's-coming-up card read "Aiming at 0.9 kg a week"
    // off the very field being ignored. A rate of 0 is a real answer ("just hold steady") and is
    // left exactly as it is; only a non-zero rate is evidence the hold was the preset talking.
    //
    // Only windows that have NOT STARTED are corrected. A window already running has days that were
    // eaten under the rate it actually had, and restating those is what the rest of this file exists
    // to prevent: the carryover ledger reconstructs a past day from the plan as it stands, so moving
    // the rate under it would read those days as surpluses and claw the difference back off the days
    // that are left. A running window's rate is fixed on What's coming up for the same reason, so the
    // way to correct one is to end it there ("I'm back", which keeps every day already run) and
    // declare a new one for what is left.
    var planToday = todayISO();
    (s.week_plans || []).forEach(function (w) {
      if (!w || !w.start || w.start <= planToday) return;
      if (!(w.hold === true || w.intent === 'hold')) return;
      if (w.acceptRateKgPerWeek == null || w.acceptRateKgPerWeek === 0) return;
      w.hold = false;                       // and so this cannot run twice on the same window
      if (w.intent === 'hold') delete w.intent;
    });
    // Reconcile the last_checkin pointer to the append-only checkins ledger on every load. A cross-device
    // merge can leave the scalar stale while the union preserves a newer check-in (see mergeStates), which
    // makes the app read "check-in due" despite a saved check-in. Healing here covers the single-copy load
    // too (no merge to trigger the fix). Only ever moves the pointer forward, never back.
    if (s.checkins && s.checkins.length) {
      var latestCheckin = s.checkins.reduce(function (m, c) { return (c && c.date && c.date > m) ? c.date : m; }, '');
      if (latestCheckin && (!s.last_checkin || latestCheckin > s.last_checkin)) s.last_checkin = latestCheckin;
    }
    // A reset that was undone before this build shipped is sitting in the copy being loaded right
    // now, watermark and all, and there may never be another merge to catch it. Applying the mark on
    // load is what makes the healing certain rather than eventual (see enforceCleared).
    enforceCleared(s, softMark(s));
    return healMacros(s);
  }

  function defaultState() {
    return {
      user_id: USER,
      profile: null, // set during onboarding
      meal_templates: [
        { id: 'm_1', user_id: USER, name: 'Breakfast', sort_order: 0 },
        { id: 'm_2', user_id: USER, name: 'Lunch', sort_order: 1 },
        { id: 'm_3', user_id: USER, name: 'Dinner', sort_order: 2 },
        { id: 'm_s', user_id: USER, name: 'Snacks', sort_order: 3 },
      ],
      day_meals: {},      // per-date meal lists overriding meal_templates: { 'YYYY-MM-DD': [{id,user_id,name,sort_order}] }
      foods: [],          // saved foods: favorites (is_favorite) + recents (updated_at); remembered serving
      // Both foods and log_entries may carry `nq`: `{ ed }`, the food's energy density in kcal per
      // 100 g (Engine.edStamp), which the estimate audit compares against measured foods. Older records
      // also hold per-100-kcal nutrients from the retired Density Score; nothing reads them any more.
      // Fibre nobody told us is `fiber_pending` on an entry (`fiber_unknown` on a saved food), and
      // Premium's estimate of it is `fiber_est`. A pending 0 is "not known", never "none".
      log_entries: [],    // what was eaten, per date+meal
      weight_entries: [], // check-ins (weight + body fat)
      targets: [],        // history of targets; last is current
      day_overrides: {},  // per-date carb/fat rebalance: { 'YYYY-MM-DD': { shiftKcal } }
      day_closed: {},     // per-date "done eating for today": { 'YYYY-MM-DD': true|false }. Lets the
                          // week forecast count a day as finished before midnight (weekForecastTargets)
      last_checkin: null, // ISO date of last completed weekly check-in (gates cadence)
      checkins: [],       // history: [{ date, weightKg, onTrack, changed, weeklyChangeKg?, deltaKcal?, tdee? }]
      pending_adjustment: null, // an un-actioned check-in proposal: { date, result } (survives reloads until approved/rejected)
      expenditure: null,  // smoothed adaptive TDEE: { kcal, n, q, updated } (null until the first check-in learns it)
      // What the user told the buddy is coming up: declared windows with four dials
      // ({ id, start, end, kind, label, intent, eating, moving, data, acceptRateKgPerWeek,
      // createdAt, outcome }). Append-only and unioned by id, like meal_templates and targets.
      week_plans: [],
      // The buddy's read of the last fortnight for one day (app/insight.js). Premium only: the model's
      // write-up, cached so a day costs one call however many times Today opens. { date, key, text,
      // action, ai } or { date, failed } when the read did not come back (the free finding stands in).
      buddy_insight: null,
      paused: false,      // goal paused (holiday mode)
      diet_break: null,       // temporary maintenance phase: { start, end, returnGoal }
      // A goal weight by a date ("80 kg by 21 Dec"). One at a time; the app works out the rate and
      // steers it at each check-in. { id, start, end, startKg, goalKg, goalType, capKg, rate,
      // maintainDays, applied: { start, end }, outcome, reviewOn, updated_at } - see PHASES_PLAN.md.
      phase: null,
      phase_log: [],          // finished phases, newest last, kept for the history and the next plan
      last_break_end: null,   // ISO date the last diet break ended (resets the dieting clock)
      diet_break_snooze: null,// ISO date until which the diet-break offer is hidden ("Not now")
      saved_meals: [],    // named multi-item meals for one-tap logging: { id, name, items:[...], created_at }
      recipes: [],        // saved recipes decomposed from a shared video/link: { id, user_id, title, source_platform, source_url, thumbnail, servings, ingredients:[{id,name,quantity,unit,grams,have}], steps:[], macros_per_serving:{kcal,protein,carbs,fat,fiber}, macros_confidence, created_at, updated_at }
      shopping_list: [],  // rolled-up things to buy: { id, name, qtys:{unit:amount}, qty_label, category, recipe_ids:[], checked, manual, added_at }
      pantry: [],         // normalised names the user "always has", skipped when adding recipe ingredients to the list
      meal_plan: [],      // planned recipes on a calendar: { id, date, recipe_id, portion, cooked, added_at }
      items: {},          // Fight / trophy inventory: { itemId: count } (e.g. the Champion Belt)
      game_awards: {},    // idempotency keys for one-time grants (the check-in badge track, etc.)
      habitat: [],        // permanent terrarium upgrades bought with Amber. A plain id list, UNIONED on merge like cosmetics: bought once, kept for good, and never lost to a stale device
      amber_ledger: [],   // append-only Amber-currency ledger: [{ id, date, delta, reason }]; balance = sum(delta). Append-only so a merge can never lose or double-count winnings (see mergeStates)
      fight: { rank: 0, wins: 0, trophies: 0, lastBossWeek: null, prestige: 0, lastAttemptDate: null, lastDailyDate: null, dailyStreak: 0, dailyBest: 0 }, // ladder + weekly boss + daily hunt + prestige; one ladder/daily attempt per logged day
      game_salt: null,    // per-user random seed for the buddy's stable-per-day mood/personality flavour (set once on first run)
      badges: { checkins: 0, inRange: 0 }, // badge-track counters: check-ins completed / in-range check-ins
      buddy: { stage: 0, stageSeen: null, name: '', personality: '', hatchedISO: null, speciesId: null, evoStage: 0, affinity: null, cosmetics: [], equipped: {} },   // stage: high-water index (naps after a break); stageSeen: highest stage already celebrated, NULL until seeded so an existing buddy's stage is never replayed as growth (see Game.stageUp); name/personality/hatchedISO/speciesId/evoStage/affinity: the individual you raise, bond-evolve, and its day/night path; cosmetics: shop-bought items owned; equipped: slot -> item id actually worn
      records: { longestStreak: 0 }, // streak records shown in the trophy cabinet
      freezes: { frozen: [] }, // streak-freeze: ISO dates auto-forgiven (max one per calendar month)
      onboarding: { welcomed: false, sawDex: false, dismissed: false }, // first-run welcome tour + getting-started checklist
      streak_credit: [], // ISO dates banked by a fresh start: days that were ACTIVE before the entries
                         // proving them were cleared. Read alongside the live logs by activeDatesSet in
                         // app.jsx, so a fresh start keeps the run it was told to keep (see freshStart)
      fresh_start: null, // ISO date of the last fresh start, so learnedTdee cannot read a pre-reset
                         // adaptive target out of a target history the user chose to keep
      deleted: {},        // deletion tombstones { entryId: deletedAtMs } so a merge/sync never resurrects a deleted item
      menstrual: { enabled: false, lastStart: null, cycleLen: 28 }, // optional cycle tracking so premenstrual water weight doesn't trigger a wrong calorie cut
      steps: {},          // daily step counts (Google Health sync or manual): { 'YYYY-MM-DD': count }. Powers the steps tile + steps-first check-in coaching.
      sleep: {},          // nightly sleep keyed by WAKE date (Google Health sync): { 'YYYY-MM-DD': { min, score, deep?, rem?, light?, awake? } }. Powers the sleep tile + readiness.
      health: {},         // daily recovery signals keyed by date (Google Health, Phase B): { 'YYYY-MM-DD': { hrv, hrvBaseline, rhr, rhrBaseline, tempDev } }. Powers the readiness score.
      googleHealth: null, // Google Health connection state (Phase 3): { connected, lastSync }; null until linked. Refresh token lives server-side only.
      // Resistance training. Blocks are the 4-week plans, logs are what was actually performed
      // (one per session, keyed to a real date), and volumeTargets are this user's own MEV/MAV/MRV
      // once a completed block has taught us something (see Training.tuneTargets). Both arrays are
      // id-keyed and unioned on merge, exactly like log_entries, so a session logged offline in the
      // gym can never be lost to a higher-_rev copy from another device.
      training: {
        blocks: [],        // [{ id, name, goal, weeks, shape, daysPerWeek, startISO, source, sourceRef, archived, sessions:[...] }]
        logs: [],          // [{ id, dateISO, blockId, sessionId, startedAt, endedAt, notes, sets:[{ exerciseId, setIndex, weightKg, reps, rir, type, done }], cardio:[{ exerciseId, minutes, note }] }]
        custom: [],        // user-invented exercises, same shape as the library rows (a primary muscle is required, or they would count for nothing)
        volumeTargets: {}, // per-muscle overrides layered on the defaults: { ch: { mev, mav, mrv } }
        volumeTargetsMinmax: {}, // the same, for the min-max style, whose numbers are on a different
                                 // scale entirely: 6 sets is a full week there and a third of one on
                                 // the volume model, so a ceiling learned on one would be nonsense
                                 // applied to the other.
        // Where you train. More than one, because people genuinely have a home setup and a gym, and
        // a plan that assumes a cable stack is useless in a garage. Picked at the start of a session
        // so anything unavailable can be swapped there and then.
        gyms: [],          // [{ id, name, type, equipment:[], bench, pullupBar }]
        prefs: { units: 'kg', experience: 'intermediate', equipment: [], daysPerWeek: 4, sessionMinutes: 60, dislikes: [], restTimer: true, currentGymId: null, plateCalc: true, restSound: true },
      },
      goals: null,
    };
  }

  function load() {
    try {
      var raw = root.localStorage.getItem(KEY);
      if (!raw) return defaultState();
      return migrate(JSON.parse(raw));
    } catch (e) {
      console.warn('store.load failed, resetting', e);
      return defaultState();
    }
  }

  function save(state) {
    root.localStorage.setItem(KEY, JSON.stringify(state));
    return state;
  }

  function reset() {
    root.localStorage.removeItem(KEY);
    return defaultState();
  }

  /* ---- Fresh start: a line, not a bonfire ----
     "Reset all data" above is the blunt instrument: it hands back defaultState, and the training
     blocks, the cookbook, the buddy, the shop and the streak go with it. That is the wrong price for
     the thing people actually want, which is for the NUMBERS to start again after a run went
     sideways or a plan drifted off a weight from three months ago.

     The first version of this cleared the food log, the weigh-ins and the check-ins by default, and
     that was the wrong instinct. MacroFactor's recommended reset - "change your expenditure start
     date" - deletes nothing at all: it moves a line, the algorithm ignores everything before it, and
     the docs describe the result as being "as if you're a new user again" while you "keep all your
     settings". Deletion lives somewhere else entirely, under account and data deletion, and their
     own help calls it "generally not ideal or necessary". They are right, for two reasons that hold
     here just as well. A cutoff is REVERSIBLE and a delete is not. And a diary is something people
     are proud of; making them trade it for a working calorie target is a bad bargain.

     So the default clears nothing you have written down. What it does is draw the line:
       - `fresh_start` is stamped with today. Everything that DECIDES a number - the learned burn,
         the dieting clock, the goal's start post, the burn estimator - refuses to look before it
         (see planFloorISO in app.jsx). Everything that DISPLAYS your history still shows all of it.
       - `expenditure` is dropped, because it is a conclusion about a run that has been closed.
       - the check-in cycle restarts today and any un-actioned proposal goes with the old run.
       - the diet-break clock and the goal pause are cleared.
       - the plan is re-anchored (opts.target) and setup is owed (onboarding.needsSetup), because
         re-anchoring on a profile nobody has confirmed is how the plan drifted in the first place.

     `keep` is then the OPT-IN destructive half, for the person who genuinely wants the log gone
     rather than retired. Every flag defaults to true at the call site; each group owns every field
     that would otherwise be orphaned (clearing the food log without its per-day meal lists leaves
     lists for days that no longer exist). See FRESH_PARTS.

     ONE COUPLING IS NOT OFFERED AS A CHOICE. Past days are scored against the target in force ON
     them, not the newest one (Engine.targetOn), so a log kept while the target history was cleared
     would have every day it holds silently re-scored against a bar set this morning. The target
     history is therefore kept whenever the food log or the check-in ledger is kept, and the fresh
     anchor is appended to it rather than replacing it. */
  var STREAK_CREDIT_DAYS = 400; // the longest run the app will ever count back (see streakEndingOn)

  // The groups a fresh start can clear, and every field each one owns. Keyed so the UI hands back a
  // plain { log: true, weight: false, ... } and neither side has to know the other's field names.
  var FRESH_PARTS = {
    log:      ['log_entries', 'day_meals', 'day_overrides', 'day_closed'],
    weight:   ['weight_entries'],
    checkins: ['checkins'],
    streak:   ['streak_credit', 'freezes', 'records'],
    foods:    ['foods', 'saved_meals'],
    recipes:  ['recipes', 'shopping_list', 'pantry', 'meal_plan'],
    training: ['training'],
    // Declared windows outlive the run that declared them: a holiday from the old cut still bridges
    // the streak and still shapes targets, so it has to be something you can put down.
    weekplans: ['week_plans', 'phase', 'phase_log'],
    // ---- The groups below are what "reset everything" reaches that a fresh start never did. They
    // are listed here, in the same map, so the reset screen and the merge read one source of truth:
    // anything the user can tick is a group the merge already knows how to keep cleared.
    // The individual you raised - name, species, evolution, the cosmetics it wears. Its own choice,
    // because clearing the diary and clearing the creature are genuinely different wishes.
    buddy:    ['buddy'],
    // Everything the game side has banked. Grouped rather than split: Amber spent on a habitat piece
    // and the piece it bought cannot sensibly go separately, and a trophy without the ladder that
    // won it is not a thing anyone means to keep.
    game:     ['fight', 'items', 'game_awards', 'amber_ledger', 'habitat', 'badges'],
    // Readings synced in from Google Health. The CONNECTION is deliberately NOT touched: this empties
    // the Move, Sleep and Readiness history, and a still-linked account re-syncs its recent window the
    // next time the app opens. Unlinking lives in Settings, where it can be undone by relinking.
    health:   ['steps', 'sleep', 'health'],
    // Your body details, and with them the plan built on top. Setup is owed after any reset anyway,
    // so the real question this asks is whether the wizard opens on your last answers or on a blank
    // form. Clearing it is what makes the account read as new rather than as yours-but-emptied.
    profile:  ['profile'],
  };
  // Cleared no matter what is kept, and listed here (rather than only assigned below) because the
  // merge has to know them too: a device that never saw the reset still holds the old expenditure.
  var FRESH_ALWAYS = ['expenditure', 'pending_adjustment', 'diet_break', 'last_break_end', 'diet_break_snooze'];

  // Which fields a given `keep` map clears. The single source of truth for both the reset itself and
  // the merge that has to keep it cleared, so the two can never fall out of step.
  // WHICH groups a given operation is even allowed to clear, which is not the same question as which
  // ones it was told to keep. A fresh start reaches the diary and nothing else: it must never touch
  // the buddy, the game or the profile, and since an absent flag means CLEAR, the only thing standing
  // between it and the creature you raised is this list. The reset screen passes RESET_GROUPS to opt
  // into the rest. Default is the fresh-start set, so every existing caller keeps its old contract.
  var FRESH_GROUPS = ['log', 'weight', 'checkins', 'streak', 'foods', 'recipes', 'training', 'weekplans'];
  var RESET_GROUPS = FRESH_GROUPS.concat(['buddy', 'game', 'health', 'profile']);

  function freshCleared(keep, groups) {
    var k = keep || {};
    var out = FRESH_ALWAYS.slice();
    (groups || FRESH_GROUPS).forEach(function (part) {
      if (!k[part] && FRESH_PARTS[part]) out = out.concat(FRESH_PARTS[part]);
    });
    // The target history stands or falls with the days that read it (see the coupling note above).
    if (!k.log && !k.checkins) out.push('targets');
    return out;
  }

  function freshStart(state, opts) {
    var o = opts || {};
    var keep = o.keep || {};
    var today = o.today || todayISO();
    var now = o.now || Date.now();
    var s = JSON.parse(JSON.stringify(state || defaultState()));
    var d0 = defaultState();
    var cleared = freshCleared(keep, o.groups);

    // Bank the streak FIRST, before the entries that prove it are thrown away. The streak is not
    // stored, it is derived from the dates carrying a log, a weigh-in or a session (see
    // activeDatesSet), so clearing two of those three would silently snap a run the user chose to
    // keep. Training dates are not banked: those logs are either kept and still read live, or
    // cleared on purpose. Skipped entirely when the streak is being cleared too.
    if (keep.streak) {
      var credit = {};
      (s.streak_credit || []).forEach(function (d) { if (d) credit[d] = 1; });
      if (!keep.log) (s.log_entries || []).forEach(function (e) { if (e && e.date) credit[e.date] = 1; });
      if (!keep.weight) (s.weight_entries || []).forEach(function (w) { if (w && w.date) credit[w.date] = 1; });
      if (!keep.training) (((s.training || {}).logs) || []).forEach(function (l) { if (l && l.dateISO) credit[l.dateISO] = 1; });
      var floorDate = shiftISO(today, -STREAK_CREDIT_DAYS);
      s.streak_credit = Object.keys(credit).filter(function (d) { return d > floorDate; }).sort();
    }
    // Safe to run after the banking above: streak_credit is only ever in `cleared` when the streak is
    // being cleared, which is the one case the banking is skipped.
    cleared.forEach(function (f) { s[f] = (d0[f] === undefined ? null : JSON.parse(JSON.stringify(d0[f]))); });

    // The check-in clock restarts today, exactly as it does for a profile saved at onboarding: the
    // first cycle of the new run begins now rather than being owed from a week that no longer exists.
    s.last_checkin = today;
    s.paused = false;
    // The day the fresh start happened. learnedTdee reads it so a KEPT target history cannot hand
    // the new plan the very expenditure this reset just forgot (see learnedTdee in app.jsx).
    s.fresh_start = today;
    // Setup is owed, and it is recorded on the state rather than held in a React variable so that
    // closing the tab halfway through cannot leave someone on a dashboard whose numbers they never
    // agreed to. Cleared by saveProfile when the wizard is finished.
    s.onboarding = Object.assign({}, s.onboarding, { needsSetup: true });
    // Clearing the buddy has to un-flag the egg pick too, or the app hands back an account with no
    // creature and no way to choose one: the picker is gated on eggPicked, and every other route to
    // a buddy assumes one already exists. Only when the buddy is actually going.
    if (cleared.indexOf('buddy') >= 0) s.onboarding.eggPicked = false;

    if (o.weightKg > 0) {
      var kg = Math.round(o.weightKg * 100) / 100;
      // profile.weightKg is only refreshed at a check-in, so it can sit months behind the scale. The
      // setup wizard this hands over to prefills its weight field from it, and a fresh start that
      // opens on a figure from three months ago is the exact drift the reset was meant to end.
      if (s.profile) s.profile.weightKg = kg;
      // A seed reading, but only when the weigh-in history is the thing being cleared: without one
      // the first check-in has nothing to measure the new run against. If the history is kept it
      // already holds readings, and writing another would invent a weigh-in that never happened.
      if (!keep.weight) s.weight_entries = [{ id: uid(), date: today, scale_weight: kg, trend_weight: kg }];
    }
    if (o.target) {
      var t = Object.assign({}, o.target);
      t.id = t.id || uid();
      t.effective_date = today;
      t.source = t.source || 'fresh-start';
      // Appended, never substituted: a kept history is what lets every day already eaten keep the
      // bar it was actually set. When the history went, this is simply the first entry of the new one.
      s.targets = (s.targets || []).filter(function (x) { return x && x.effective_date && x.effective_date < today; }).concat([t]);
    }

    // The watermark, the narrower counterpart to _wipe. Without it the very next merge from a device
    // that has not seen the reset unions every cleared collection straight back in. It carries the
    // LIST of what was cleared, because unlike a wipe, what a fresh start clears is a choice.
    // `on` is the same line as fresh_start, and it is what makes the mark ENFORCEABLE rather than
    // merely advisory: a watermark can only ever discard a copy that admits to being older, and a
    // copy that has wrongly been stamped with the watermark (see enforceCleared) admits to nothing.
    // The date says what the reset MEANT - nothing dated before this day belongs in a cleared
    // collection - so it can be applied to the merged result itself, every time, for ever.
    s._soft = { at: now, on: today, cleared: cleared };
    s._rev = now;
    return s;
  }

  // A pre-fresh-start copy, with exactly the fields that reset cleared emptied out. Everything else
  // it holds still merges normally, which is the whole difference between this and _wipe: a wipe
  // discards such a copy wholesale, and would take the gym session it logged offline with it.
  var DEFAULT_CLEARED = ['log_entries', 'weight_entries', 'checkins', 'targets', 'day_overrides', 'day_meals'];
  function softMark(s) {
    // Tolerates the first shape this shipped in, a bare timestamp, which meant the default set.
    var m = s && s._soft;
    if (!m) return null;
    if (typeof m === 'number') return { at: m, on: null, cleared: DEFAULT_CLEARED };
    return { at: +m.at || 0, on: m.on || null, cleared: Array.isArray(m.cleared) ? m.cleared : DEFAULT_CLEARED };
  }

  /* ---- Keeping a reset cleared, when the watermark alone cannot ----
     The watermark above decides between two COPIES: a copy that does not carry it is not descended
     from the reset and loses. That is enough right up until a copy carries the watermark and the
     cleared history both, and then it is enough of nothing - every later merge reads it as descended
     from the reset and unions the resurrected entries on for ever.

     That state is not hypothetical: builds before the watermark-alone guard (see mergeStates) let a
     second tab's pre-reset copy through on a racing _rev and then stamped the watermark onto the
     union, and any device that reset from one of those builds is still carrying the result. Nothing
     downstream can tell those entries from real ones, so the reset stays undone no matter how many
     times the app is reopened.

     So the mark carries a DATE as well as a time, and it is enforced on the RESULT rather than used
     to pick a winner: in a collection the reset cleared, nothing dated before the line survives. It
     is idempotent, it heals a copy that is already poisoned the first time it is read, and it needs
     no agreement between devices.

     The one thing it must not eat is a day back-filled AFTER the reset - somebody logging Saturday's
     dinner on Sunday, either side of a line drawn between them. Ids minted by uid() begin with the
     millisecond they were created, so an entry that was WRITTEN after the mark is kept whatever day
     it is dated: the floor only removes entries that predate the line in both senses. Entries with
     no readable id are pre-reset history by definition (nothing this app writes lacks one), and the
     date-keyed maps have no id to read, so those go on the date alone. */
  function idTime(id) {
    if (typeof id !== 'string' || id.length < 8) return 0;
    var t = parseInt(id.slice(0, 8), 36);
    // A plausible ms timestamp only: anything else is an id from somewhere other than uid().
    return (t >= 1e12 && t <= 4e12) ? t : 0;
  }
  // Fields the floor knows how to read a date off. Anything not listed here is left alone: the
  // watermark still protects it, and inventing a date for a recipe or a saved food to prune it by
  // would be guessing.
  var CLEAR_DATED = {
    log_entries: 'date', weight_entries: 'date', checkins: 'date', targets: 'effective_date',
    week_plans: 'end',
  };
  var CLEAR_MAPS = ['day_meals', 'day_overrides', 'day_closed'];
  function enforceCleared(s, mark) {
    if (!s || !mark || !mark.on || !mark.cleared || !mark.cleared.length) return s;
    var on = mark.on, at = +mark.at || 0;
    var gone = {}; mark.cleared.forEach(function (f) { gone[f] = 1; });
    // Strictly BEFORE the line. The day of the reset is the first day of the new run and everything
    // on it is being written now, so a same-day entry is left alone rather than judged on an id that
    // an import or an older id scheme may not have minted. The line is what the user was promised -
    // "my burn is logged from Tuesday" - and it is drawn between days, not inside one.
    var stale = function (item, dateKey) {
      var d = item && item[dateKey];
      return !!d && d < on && idTime(item.id) < at;
    };
    Object.keys(CLEAR_DATED).forEach(function (f) {
      if (!gone[f] || !Array.isArray(s[f])) return;
      s[f] = s[f].filter(function (x) { return !stale(x, CLEAR_DATED[f]); });
    });
    CLEAR_MAPS.forEach(function (f) {
      if (!gone[f] || !s[f] || typeof s[f] !== 'object') return;
      var out = {};
      Object.keys(s[f]).forEach(function (d) { if (!(d < on)) out[d] = s[f][d]; });
      s[f] = out;
    });
    // Banked streak days and forgiven misses are bare dates with nothing to date their writing by,
    // and both are only ever historical, so the line alone decides.
    if (gone.streak_credit && Array.isArray(s.streak_credit)) {
      s.streak_credit = s.streak_credit.filter(function (d) { return !(d && d < on); });
    }
    if (gone.freezes && s.freezes && Array.isArray(s.freezes.frozen)) {
      s.freezes = Object.assign({}, s.freezes, { frozen: s.freezes.frozen.filter(function (d) { return !(d && d < on); }) });
    }
    // Training is cleared as one object; its logs are the dated part of it.
    if (gone.training && s.training && Array.isArray(s.training.logs)) {
      s.training = Object.assign({}, s.training, {
        logs: s.training.logs.filter(function (l) { return !(l && l.dateISO && l.dateISO < on && idTime(l.id) < at); }),
      });
    }
    return s;
  }
  function withoutCleared(s, fields) {
    var d0 = defaultState();
    var out = Object.assign({}, s);
    (fields || []).forEach(function (f) { out[f] = (d0[f] === undefined ? null : JSON.parse(JSON.stringify(d0[f]))); });
    return out;
  }

  // Union two arrays by a stable key, keeping the FIRST occurrence on conflict (callers pass the
  // authoritative array first). Anything without a key is kept as-is (never dropped).
  function unionBy(primary, secondary, keyFn) {
    var seen = {}, out = [], anon = 0;
    function add(arr) {
      (arr || []).forEach(function (e) {
        if (e == null) return;
        var k = keyFn(e); if (k == null) k = '__anon' + (anon++);
        if (seen[k]) return; seen[k] = 1; out.push(e);
      });
    }
    add(primary); add(secondary);
    return out;
  }

  /* Training logs, merged SET BY SET rather than row by row.
   *
   * A session is one long write: the log row is created on the first tick and rewritten on every one
   * after it. Union by id alone takes the whole row from the higher-_rev copy, so a session touched
   * on two devices - a phone in the gym and a tab left open at home, or the same session logged
   * either side of a sync - kept one device's sets and dropped the other's wholesale.
   *
   * Sets are identified by the line of the plan they belong to and their position in it, which is
   * exactly the pair the runner already writes for its own regrouping. Where both copies have the
   * same set, the higher-_rev one wins, because that is the later edit. Where only one has it, it is
   * kept: nobody's ticked set is ever dropped by a merge.
   */
  function mergeTrainingLog(newer, older) {
    if (!newer) return older;
    if (!older) return newer;
    var out = Object.assign({}, older, newer);
    // A session finished on either device is finished. The other copy simply had not seen it yet.
    out.endedAt = newer.endedAt || older.endedAt || null;
    out.startedAt = older.startedAt || newer.startedAt || null;
    // Per-movement prescriptions and notes are keyed maps: union them, newer wins on a shared key.
    out.itemTargets = Object.assign({}, older.itemTargets || {}, newer.itemTargets || {});
    out.exerciseNotes = Object.assign({}, older.exerciseNotes || {}, newer.exerciseNotes || {});
    var key = function (s) { return (s.itemId || s.exerciseId || '') + '#' + (s.setIndex == null ? '' : s.setIndex); };
    /* A set that carries an `id` is that set wherever it turns up, so two devices that each ADD a set
       at the same position keep both: they are different sets that happen to want the same slot.
       A set from before ids existed is still known by where it sits, and is dropped when a set with
       an id already holds that place, because the id'd one is the same set written by a newer
       build. Anything else is kept: nobody's ticked set is ever dropped by a merge. */
    var byId2 = {}, idAt = {}, posSeen = {}, sets = [];
    var all = [].concat(newer.sets || [], older.sets || []);
    all.forEach(function (s) { if (s && s.id) idAt[key(s)] = 1; });
    all.forEach(function (s) {
      if (!s) return;
      if (s.id) {
        if (byId2[s.id]) return;
        byId2[s.id] = 1; sets.push(s);
        return;
      }
      var k = key(s);
      if (idAt[k] || posSeen[k]) return;
      posSeen[k] = 1; sets.push(s);
    });
    out.sets = sets;
    return out;
  }
  function unionLogs(newer, older) {
    var byId3 = {};
    (older || []).forEach(function (l) { if (l && l.id != null) byId3[l.id] = l; });
    var out = [], seen = {};
    (newer || []).forEach(function (l) {
      if (!l) return;
      if (l.id == null) { out.push(l); return; }
      seen[l.id] = 1;
      out.push(byId3[l.id] ? mergeTrainingLog(l, byId3[l.id]) : l);
    });
    (older || []).forEach(function (l) { if (l && (l.id == null || !seen[l.id])) out.push(l); });
    return out;
  }

  // Conflict-free merge of two full states. The append-only collections (food log, weigh-ins,
  // check-ins, foods, saved meals, targets, catches, freezes, awards) are UNIONED so a save can
  // never lose an entry the other copy has. Scalar/derived fields come from the higher-_rev state.
  // This is the core safeguard against last-writer-wins overwriting good data with a stale copy.
  function mergeStates(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    // Reset watermark. "Reset all data" stamps the fresh, empty baseline with _wipe = t (and _rev = t).
    // A copy that does not carry that watermark is not descended from the reset: it was loaded before
    // it, and everything it holds is the history the reset threw away. Its entries must NOT be unioned
    // back in, or the union below would silently undo the reset (the exact bug where a wiped log or
    // engine reappears after closing and reopening the app). The post-reset baseline, and any edit
    // descended from it, carries _wipe forward and wins wholesale.
    //
    // The test is the WATERMARK ALONE, deliberately, and not "_wipe and _rev both predate the wipe" as
    // it once was. A second tab or a second device that was open across the reset keeps editing its
    // pre-reset copy, so its _rev races past t while its _wipe stays 0, and that copy then passed the
    // old test and unioned every cleared collection straight back. That is the whole of the reported
    // bug: the reset appeared to work and the history was back at the next sync from the other device.
    // Comparing only _wipe also takes the two devices' clocks out of it - the values are compared to
    // each other, never to a local now() - so skew can no longer decide whether a reset holds.
    //
    // The price is that a device which was offline ACROSS the reset loses whatever it logged while it
    // was away, because nothing distinguishes those entries from the pre-reset history sitting beside
    // them in the same copy. That is the right way round: "Reset all data" is the blunt instrument (see
    // freshStart below for the one that draws a line instead), and a reset that quietly comes undone is
    // the worse failure. Everything a device holds AFTER it has merged once carries the watermark, so
    // this only ever bites the copy that never saw the reset at all.
    var wipe = Math.max((a._wipe || 0), (b._wipe || 0));
    if (wipe) {
      var preWipe = function (s) { return (s._wipe || 0) < wipe; };
      if (preWipe(a)) return b;
      if (preWipe(b)) return a;
    }
    var ra = (a && a._rev) || 0, rb = (b && b._rev) || 0;
    var newer = ra >= rb ? a : b, older = ra >= rb ? b : a;
    // Fresh-start watermark, the narrower cousin of _wipe above. A fresh start stamps _soft with the
    // time AND the list of fields it chose to clear, so a copy that predates it must NOT be discarded
    // wholesale the way a pre-wipe copy is: it may hold the only record of a gym session or a recipe
    // saved offline. It loses exactly what that reset cleared and keeps its place in every other
    // union, so the food log stays gone while nothing the user kept is collateral damage.
    // Two fresh starts on two devices inside one sync gap is not a case worth extra machinery: the
    // later one's choices win, which is the more recent statement of what the user wanted.
    var ma = softMark(a), mb = softMark(b);
    var mark = (!ma || (mb && mb.at > ma.at)) ? mb : ma;
    if (mark && mark.at) {
      // Watermark alone, for the same reason the wipe guard above compares only _wipe: the copy that
      // resurrects a cleared group is precisely the tab or device that was open ACROSS the reset, and
      // its _rev races past the mark the moment it saves. Requiring _rev to predate the mark handed
      // that copy a free pass and let it union every cleared collection back in. This guard is gentler
      // than the wipe: a pre-reset copy is not discarded, it only loses the fields the reset chose to
      // clear, so a session logged offline in the gym still arrives as long as training was kept.
      var preSoft = function (s) { var m = softMark(s); return (m ? m.at : 0) < mark.at; };
      if (preSoft(newer)) newer = withoutCleared(newer, mark.cleared);
      if (preSoft(older)) older = withoutCleared(older, mark.cleared);
      // Rebind a and b to the stripped copies. The unions below read newer/older, but the field-wise
      // rules further down (expenditure, records, badges, buddy, fight) read a and b, and a rule like
      // "keep whichever expenditure was learned most recently" will happily reach into the pre-reset
      // copy and hand back the very figure this reset threw away. Stripping in one place, here, is
      // what stops the next rule added below from quietly reopening the same hole.
      a = (ra >= rb) ? newer : older;
      b = (ra >= rb) ? older : newer;
    }
    var out = JSON.parse(JSON.stringify(newer));
    var byId = function (e) { return e && e.id; };
    var byDate = function (e) { return e && e.date; };
    out.log_entries    = unionBy(newer.log_entries,    older.log_entries,    byId);
    out.weight_entries = unionBy(newer.weight_entries, older.weight_entries, byId);
    out.foods          = unionBy(newer.foods,          older.foods,          byId);
    out.saved_meals    = unionBy(newer.saved_meals,    older.saved_meals,    byId);
    out.recipes        = unionBy(newer.recipes,        older.recipes,        byId);
    out.shopping_list  = unionBy(newer.shopping_list,  older.shopping_list,  byId);
    out.pantry         = Array.from(new Set([].concat(older.pantry || [], newer.pantry || [])));
    // Streak credit is a bank of days already earned, so it unions like the pantry: a device that
    // never saw a soft reset must not be able to un-bank the run the reset preserved.
    out.streak_credit  = Array.from(new Set([].concat(older.streak_credit || [], newer.streak_credit || []))).sort();
    out.meal_plan      = unionBy(newer.meal_plan,      older.meal_plan,      byId);
    // Meal names/order: union by id so a rename or added meal on one device isn't lost to a
    // higher-_rev copy that never saw it. Removals are tombstoned at save time (see the settings
    // editor), so the alive() filter below drops a meal deleted on either device rather than letting
    // the union resurrect it. Re-sorted by sort_order after the union so the merged order stays sane.
    out.meal_templates = unionBy(newer.meal_templates, older.meal_templates, byId);
    out.targets        = unionBy(newer.targets,        older.targets,        byId);
    // Declared windows: unioned by id so a plan made on the phone survives a merge from the laptop.
    // Cancelling one tombstones it, exactly as removing a default meal does.
    out.week_plans     = unionBy(newer.week_plans,     older.week_plans,     byId);
    // Finished phases are history: union by id so neither device loses one. The live `phase` is a
    // single setting and the newer copy wins, like diet_break.
    out.phase_log      = unionBy(newer.phase_log,      older.phase_log,      byId);
    out.checkins       = unionBy(newer.checkins,       older.checkins,       byDate);
    // Training: a session is logged in the gym, often offline, often on the phone while the laptop
    // holds a higher _rev. Union by id so neither device's work is dropped. prefs and volumeTargets
    // are settings, so the newer copy simply wins (the JSON clone above already did that).
    out.training = Object.assign({}, older.training || {}, newer.training || {});
    out.training.blocks = unionBy((newer.training || {}).blocks, (older.training || {}).blocks, byId);
    out.training.logs   = unionLogs((newer.training || {}).logs,   (older.training || {}).logs);
    out.training.custom = unionBy((newer.training || {}).custom, (older.training || {}).custom, byId);
    // Amber currency is an append-only ledger: union by entry id so a device that earned or spent
    // offline can never have its Amber lost or double-counted. Balance is recomputed from this.
    out.amber_ledger   = unionBy(newer.amber_ledger,   older.amber_ledger,   byId);
    // Habitat upgrades are permanent and cost real effort, so like cosmetics they union rather than
    // taking the newer copy wholesale: a device that never saw a purchase must not undo it.
    if (a.habitat || b.habitat) {
      var hab = {};
      [].concat(a.habitat || [], b.habitat || []).forEach(function (h) { if (h != null) hab[h] = 1; });
      out.habitat = Object.keys(hab);
    }
    // date-keyed maps: union keys, newer wins on a shared date
    out.day_meals     = Object.assign({}, older.day_meals || {},     newer.day_meals || {});
    out.day_overrides = Object.assign({}, older.day_overrides || {}, newer.day_overrides || {});
    out.day_closed    = Object.assign({}, older.day_closed || {},    newer.day_closed || {});
    out.game_awards   = Object.assign({}, older.game_awards || {},   newer.game_awards || {});
    out.steps         = Object.assign({}, older.steps || {},         newer.steps || {}); // newer wins per date (Google Health resync / manual edit)
    out.sleep         = Object.assign({}, older.sleep || {},         newer.sleep || {}); // newer wins per wake date
    out.health        = Object.assign({}, older.health || {},        newer.health || {}); // recovery signals, newer wins per date
    // googleHealth: a server-backed connection flag that must survive a merge from a device/tab that
    // never linked (or holds an older snapshot). Taking `newer` wholesale (as the JSON copy does) lets a
    // higher-_rev copy with no connection silently wipe a live link, so the UI flips to "not connected"
    // even though the server is still synced. Instead keep the most RECENT connection event across the
    // two copies: a live/synced link stamps lastSync, an explicit unlink stamps disconnectedAt, and a
    // copy that never linked has neither (time 0) so it can no longer clobber a live connection.
    var ghTime = function (g) { return g ? (Date.parse(g.lastSync) || Date.parse(g.disconnectedAt) || 0) : 0; };
    out.googleHealth = (ghTime(newer.googleHealth) >= ghTime(older.googleHealth) ? newer.googleHealth : older.googleHealth) || null;
    // (The Macrodex catch state - catch_log, sleepDex, primed, dex_boost, eggs, breakthrough - was
    // removed. migrate() strips it on load, so there is nothing here to union.)
    // freezes: union the forgiven dates
    var fz = {};
    [older, newer].forEach(function (s) { (((s.freezes || {}).frozen) || []).forEach(function (d) { fz[d] = 1; }); });
    out.freezes = Object.assign({}, newer.freezes, { frozen: Object.keys(fz).sort() });
    // Deletion tombstones: union both maps (latest timestamp wins), then drop any unioned entry whose
    // id is tombstoned. Without this a merge resurrects deleted items, since the other copy still has them.
    var del = {};
    [older.deleted || {}, newer.deleted || {}].forEach(function (src) {
      for (var id in src) { if (Object.prototype.hasOwnProperty.call(src, id) && (!del[id] || src[id] > del[id])) del[id] = src[id]; }
    });
    var alive = function (arr) { return (arr || []).filter(function (e) { return !(e && e.id != null && del[e.id]); }); };
    out.log_entries    = alive(out.log_entries);
    out.weight_entries = alive(out.weight_entries);
    out.foods          = alive(out.foods);
    out.saved_meals    = alive(out.saved_meals);
    out.recipes        = alive(out.recipes);
    out.shopping_list  = alive(out.shopping_list);
    out.meal_plan      = alive(out.meal_plan);
    out.week_plans     = alive(out.week_plans);
    out.training.blocks = alive(out.training.blocks);
    out.training.logs   = alive(out.training.logs);
    // A movement folded into another is tombstoned, or the older copy's list would put it back.
    out.training.custom = alive(out.training.custom);
    out.meal_templates = alive(out.meal_templates)
      .slice().sort(function (x, y) { return ((x && x.sort_order) || 0) - ((y && y.sort_order) || 0); });
    // Cap tombstones to the 1000 most recent so the map can't grow without bound.
    var dids = Object.keys(del);
    if (dids.length > 1000) { dids.sort(function (x, y) { return del[y] - del[x]; }); var cap = {}; dids.slice(0, 1000).forEach(function (id) { cap[id] = del[id]; }); del = cap; }
    out.deleted = del;
    // last_checkin is a pointer INTO the append-only checkins ledger, not an independent scalar.
    // The JSON clone above copies it from the higher-_rev copy, which desyncs it when the OTHER copy
    // recorded a check-in the union preserves: the ledger gains the entry but the pointer stays stale,
    // so the app reads "not checked in today" despite a saved check-in (the "check-in won't take shape"
    // bug). Reconcile it to the latest of both pointers and the newest merged entry (a resume-from-pause
    // can legitimately set last_checkin ahead of any checkins entry, so keep the max, never move back).
    var latestEntry = (out.checkins || []).reduce(function (m, c) { return (c && c.date && c.date > m) ? c.date : m; }, '');
    var lcCandidates = [a.last_checkin, b.last_checkin, latestEntry].filter(Boolean).sort();
    out.last_checkin = lcCandidates.length ? lcCandidates[lcCandidates.length - 1] : (out.last_checkin || null);

    // ---- Other derived scalars with the same last-writer-wins hazard as last_checkin ----
    // The JSON clone takes each of these from the higher-_rev copy, but they are monotonic or
    // recency-based: a stale-but-higher-_rev copy would drag them backward and discard progress the
    // other copy holds (learned after an offline check-in, a battle won on another device, etc).
    // Reconcile each by its own correct rule instead of last-writer-wins.
    var maxNum = function (x, y) { return Math.max((+x || 0), (+y || 0)); };
    var laterStr = function (x, y) { return (x || '') >= (y || '') ? (x || null) : (y || null); };

    // Adaptive TDEE: keep whichever copy LEARNED it most recently (stamped `updated` each check-in),
    // not the higher-_rev copy, which may not be the one that ran the latest check-in. A stale
    // expenditure skews the next target calculation until a future check-in overwrites it.
    var expA = a.expenditure, expB = b.expenditure;
    if (expA || expB) out.expenditure = ((expA && expA.updated) || '') >= ((expB && expB.updated) || '') ? (expA || expB) : (expB || expA);

    // Monotonic trophy-track counters and the longest-streak record: take the max so a device that
    // fell behind can never lower them.
    out.badges = Object.assign({}, newer.badges, {
      checkins: maxNum((a.badges || {}).checkins, (b.badges || {}).checkins),
      inRange:  maxNum((a.badges || {}).inRange,  (b.badges || {}).inRange),
    });
    out.records = Object.assign({}, newer.records, { longestStreak: maxNum((a.records || {}).longestStreak, (b.records || {}).longestStreak) });

    // Buddy is the individual the user raises, so a wholesale copy from a stale-but-higher-_rev
    // device can wipe the name, evolution or bought cosmetics it never saw (the JSON clone above only
    // carried the newer copy's buddy). Reconcile field-wise: growth stage and evoStage are high-water
    // marks (max, never regress); hatchedISO is the earliest known birth; identity fields prefer the
    // newer copy's value but never let an empty one clobber a set one (so a rename wins but a default
    // does not); owned cosmetics are UNIONED so an Amber-bought item can never be lost on a merge.
    if (out.buddy || a.buddy || b.buddy) {
      var ba = a.buddy || {}, bb = b.buddy || {}, bn = newer.buddy || {}, bo = older.buddy || {};
      var preferSet = function (x, y) { return (x != null && x !== '') ? x : (y != null && y !== '' ? y : (x != null ? x : y)); };
      var cos = {};
      [].concat(ba.cosmetics || [], bb.cosmetics || []).forEach(function (c) { if (c != null) cos[c] = 1; });
      var births = [ba.hatchedISO, bb.hatchedISO].filter(Boolean).sort();
      // Which cosmetic sits in each slot: the newer copy's choice wins per slot, but a slot the newer
      // copy never set falls back to the older one, so equipping on one device can't blank a slot the
      // other device had dressed. An explicit null (taken off) is a real choice and is preserved.
      var eqa = ba.equipped || {}, eqb = bb.equipped || {};
      var eqNew = bn.equipped || {}, eqOld = bo.equipped || {};
      var equipped = null;
      if (Object.keys(eqa).length || Object.keys(eqb).length) {
        equipped = Object.assign({}, eqOld);
        Object.keys(eqNew).forEach(function (k) { equipped[k] = eqNew[k]; });
      }
      // High-water like stage, EXCEPT that "never seeded" has to survive the merge: maxNum would turn
      // a pair of absent markers into 0, and a legacy buddy already at stage 4 would then read as a
      // four-stage rise and fire a celebration it never earned. Only fold when a side really has one.
      var seenA = ba.stageSeen, seenB = bb.stageSeen;
      var stageSeen = (seenA == null && seenB == null) ? null : maxNum(seenA, seenB);
      out.buddy = Object.assign({}, out.buddy || {}, {
        stage: maxNum(ba.stage, bb.stage),
        stageSeen: stageSeen,
        evoStage: maxNum(ba.evoStage, bb.evoStage),
        name: preferSet(bn.name, bo.name),
        personality: preferSet(bn.personality, bo.personality),
        speciesId: preferSet(bn.speciesId, bo.speciesId),
        affinity: preferSet(bn.affinity, bo.affinity),
        hatchedISO: births.length ? births[0] : ((out.buddy || {}).hatchedISO || null),
        cosmetics: Object.keys(cos),
      });
      if (equipped) out.buddy.equipped = equipped;
    }

    // First-run flags only ever flip true; OR them so a stale copy can't re-trigger onboarding.
    var oa = a.onboarding || {}, ob = b.onboarding || {};
    out.onboarding = Object.assign({}, older.onboarding, newer.onboarding, {
      welcomed: !!(oa.welcomed || ob.welcomed), sawDex: !!(oa.sawDex || ob.sawDex), dismissed: !!(oa.dismissed || ob.dismissed),
      // Hatch staples once done stay done (see hatchTasks), so they OR across copies the same way.
      staples: Object.assign({}, oa.staples, ob.staples),
    });

    // Dino-fight progress has no append-only ledger, so a wholesale copy loses wins/rank earned on the
    // other device. Reconcile field-wise: prestige and the cumulative counters are monotonic (max);
    // ladder rank counts only WITHIN the top prestige tier (prestiging resets rank to 0, so a
    // lower-prestige copy's larger rank must not win); date gates take the later value; the daily
    // streak follows whichever copy logged the more recent daily win.
    if (a.fight || b.fight) {
      var fa = a.fight || {}, fb = b.fight || {};
      var prestige = maxNum(fa.prestige, fb.prestige);
      var rankAt = function (f) { return (+f.prestige || 0) === prestige ? (+f.rank || 0) : 0; };
      var dailyFrom = (fa.lastDailyDate || '') >= (fb.lastDailyDate || '') ? fa : fb;
      out.fight = Object.assign({}, newer.fight, {
        prestige: prestige,
        rank: Math.max(rankAt(fa), rankAt(fb)),
        wins: maxNum(fa.wins, fb.wins),
        trophies: maxNum(fa.trophies, fb.trophies),
        dailyBest: maxNum(fa.dailyBest, fb.dailyBest),
        dailyStreak: (+dailyFrom.dailyStreak || 0),
        lastDailyDate: laterStr(fa.lastDailyDate, fb.lastDailyDate),
        lastAttemptDate: laterStr(fa.lastAttemptDate, fb.lastAttemptDate),
        lastBossWeek: laterStr(fa.lastBossWeek, fb.lastBossWeek),
      });
    }
    out._rev = Math.max(ra, rb);
    out._wipe = wipe; // carry the reset watermark forward so it keeps protecting later merges
    if (mark && mark.at) out._soft = mark; // likewise for a fresh start, or the next stale device undoes it
    // The fresh-start date gates learnedTdee against a KEPT target history, so it must survive a
    // merge with a device that never saw the reset (which would otherwise carry no date at all).
    var fsA = (a && a.fresh_start) || '', fsB = (b && b.fresh_start) || '';
    if (fsA || fsB) out.fresh_start = fsA >= fsB ? fsA : fsB;
    // Last, on the result: the guards above choose between copies, and this is what holds when both
    // of them carry the watermark and only one of them should (see enforceCleared).
    return enforceCleared(out, mark);
  }

  var Store = {
    USER: USER,
    isoOf: isoOf,
    todayISO: todayISO,
    uid: uid,
    defaultState: defaultState,
    migrate: migrate,
    mergeStates: mergeStates,
    load: load,
    save: save,
    reset: reset,
    freshStart: freshStart,
    FRESH_PARTS: FRESH_PARTS,
    FRESH_GROUPS: FRESH_GROUPS,
    RESET_GROUPS: RESET_GROUPS,
    freshCleared: freshCleared,
    enforceCleared: enforceCleared,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
  root.Store = Store;
})(typeof window !== 'undefined' ? window : this);
