/*
 * engine.js - Adaptive nutrition engine (pure, framework-free)
 * Weights in KG internally; body fat is a percent. Exposes window.Engine + Node module.exports.
 * v2: steps+training TDEE model, moderate protein, calorie cycling + carryover. See PLAN.md §3–4.
 */
(function (root) {
  'use strict';

  var KCAL_PER_KG = 7700;
  var KCAL_PER_STEP_PER_KG = 0.00057; // ~0.04 kcal/step at 70kg; scales with bodyweight
  var KCAL_PER_GYM_SESSION_PER_KG = 5.5; // ~410 kcal for a 75kg lifter, moderate-hard session
  var RESTING_MULT = 1.2; // BMR + thermic effect of food + baseline (non-step) daily movement
  var DIET_STYLE_FAT_PCT = { balanced: 0.28, lower_carb: 0.38, higher_carb: 0.22 };
  var KCAL_FLOOR = 1200; // absolute daily-calorie floor for female/unknown; males get 1500 via kcalFloor()
  var KCAL_FLOOR_MALE = 1500;
  var FAT_FLOOR_G_PER_KG = 0.8;      // default fat floor, PLAN sec 3.4
  var FAT_HARD_MIN_G_PER_KG = 0.5;   // hard minimum, only reached when the kcal budget is squeezed
  var COMPLETE_DAY_MIN_PCT = 0.6;    // a logged day under 60% of its target counts as incomplete

  // One principled, sex-scaled floor for initial targets, adaptive changes, and cycling low days.
  function kcalFloor(profile) { return (profile && profile.sex === 'male') ? KCAL_FLOOR_MALE : KCAL_FLOOR; }

  function round(n, dp) { var f = Math.pow(10, dp || 0); return Math.round(n * f) / f; }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }

  function mifflinBMR(p) {
    var s = p.sex === 'male' ? 5 : -161;
    return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + s;
  }

  // Transparent activity model from average daily steps + weekly gym sessions.
  function tdeeBreakdown(p) {
    var bmr = mifflinBMR(p);
    var resting = bmr * RESTING_MULT;
    var stepsKcal = (p.avgSteps || 0) * KCAL_PER_STEP_PER_KG * p.weightKg;
    var gymKcal = ((p.gymSessionsPerWeek || 0) * KCAL_PER_GYM_SESSION_PER_KG * p.weightKg) / 7;
    var tdee = resting + stepsKcal + gymKcal;
    return {
      bmr: round(bmr), resting: round(resting),
      stepsKcal: round(stepsKcal), gymKcal: round(gymKcal), tdee: round(tdee),
    };
  }
  function tdeeFromProfile(p) { return tdeeBreakdown(p).tdee; }
  // How much the burn moves per kg of bodyweight, from the same model: BMR, steps and training all
  // scale with weight. A learned burn is only true AT the weight it was measured at; this is what
  // carries it to another one (see updateExpenditure's `ref`).
  function burnPerKg(p) {
    return round(10 * RESTING_MULT + (p.avgSteps || 0) * KCAL_PER_STEP_PER_KG + ((p.gymSessionsPerWeek || 0) * KCAL_PER_GYM_SESSION_PER_KG) / 7, 2);
  }

  // Evidence-based sustainable rate guardrail. Helms et al.: ~0.5–1% of bodyweight/week during a cut
  // best preserves lean mass, with leaner dieters sitting at the slower end; lean bulks want roughly
  // 0.25–0.5%/week to limit fat gain (Nippard). Returns the recommended ceiling (kg/wk), the user's
  // target, and whether they're above it, used to warn, not to silently override the user's choice.
  function rateGuidance(p) {
    var bw = p.weightKg || 0;
    var target = Math.abs(p.rateKgPerWeek || 0);
    if (p.goalType === 'maintain') return { maxKg: 0, pctCap: 0, targetKg: 0, tooFast: false };
    var pctCap;
    if (p.goalType === 'gain') { pctCap = 0.005; }
    else { // cut, tighten for lean individuals
      var bf = p.bodyFatPct;
      var lean = (bf != null) && ((p.sex === 'male' && bf < 12) || (p.sex !== 'male' && bf < 20));
      pctCap = lean ? 0.0075 : 0.01;
    }
    var maxKg = round(bw * pctCap, 2);
    return { maxKg: maxKg, pctCap: pctCap, targetKg: round(target, 2), tooFast: target > maxKg + 1e-9, pctOfBW: bw ? round((target / bw) * 100, 2) : 0 };
  }

  function goalDailyDelta(goalType, rateKgPerWeek) {
    var perDay = (Math.abs(rateKgPerWeek || 0) * KCAL_PER_KG) / 7;
    if (goalType === 'cut') return -perDay;
    if (goalType === 'gain') return perDay;
    return 0;
  }

  function fatFreeMassKg(weightKg, bodyFatPct) {
    if (bodyFatPct == null || isNaN(bodyFatPct)) return null;
    return weightKg * (1 - bodyFatPct / 100);
  }

  // Reference mass for protein: lean (fat-free) mass when body fat is known,
  // otherwise fall back to bodyweight. Sizing protein to lean mass avoids
  // over-prescribing it for higher-body-fat users.
  function proteinReferenceKg(p) {
    var ffm = fatFreeMassKg(p.weightKg, p.bodyFatPct);
    return (ffm != null && ffm > 0) ? ffm : p.weightKg;
  }
  // Goal-aware default protein, expressed per kg of LEAN (fat-free) mass.
  // Grounded in Helms et al. 2014 (2.3-3.1 g/kg FFM during an energy deficit,
  // scaled up with leanness/deficit severity) and Nippard's practical ranges
  // (cut 1.8-2.7 g/kg bodyweight, maintain/gain 1.6-2.2 g/kg bodyweight).
  // On a lean-mass basis these map to roughly: cut 2.4, maintain 2.1, gain 2.0.
  var DEFAULT_PROTEIN_G_PER_KG_LBM = { cut: 2.4, maintain: 2.1, gain: 2.0 };
  function defaultProteinPerKgLBM(goalType) {
    return DEFAULT_PROTEIN_G_PER_KG_LBM[goalType] || 2.2;
  }
  /* ---- the adaptive protein model -------------------------------------------------------------
   *
   * Protein scaled to lean mass already moves as body composition does: lose fat at the same weight
   * and the reference mass rises, so the gram target rises with it. That is only half of what the
   * literature actually says. The COEFFICIENT moves too.
   *
   *   Helms et al. 2014 (IJSNEM), the systematic review this app's band comes from, puts an
   *   energy-restricted, resistance-trained athlete at 2.3-3.1 g/kg of fat-free mass and is explicit
   *   that the figure "scales upwards with severity of caloric restriction AND leanness". Two
   *   moderators, not one, and the review's population is contest-prep lean - the 3.1 end belongs to
   *   somebody at 6-10% body fat, not to somebody in the low twenties.
   *
   *   Refalo et al. 2025 (Strength & Conditioning Journal), a Bayesian meta-regression over 29
   *   studies, finds a >97% probability of a linear dose-response between protein and favourable
   *   fat-free-mass change, and - the part that matters here - that the relationship is STRONGER
   *   when baseline body fat is lower. Someone carrying more fat has more of it to mobilise, so
   *   their muscle is under less threat and the marginal gram buys less.
   *
   *   Morton et al. 2018 (BJSM, 49 RCTs) anchors the other end: in energy balance, gains plateau
   *   around 1.6 g/kg bodyweight with the confidence interval reaching 2.2. That is what keeps the
   *   maintain and gain bands from drifting upwards with the cut band.
   *
   * So the model is: a goal base, plus an adjustment for leanness, plus one for how hard the deficit
   * is, clamped to the goal's evidence band.
   *
   * THE COEFFICIENTS BELOW ARE ANCHORS, NOT PUBLISHED FIGURES. No paper reports a slope per point of
   * body fat. They are chosen so the model REPRODUCES the published ranges at their endpoints - a
   * contest-lean dieter in a severe deficit lands near Helms' 3.1, somebody in the low twenties on a
   * moderate deficit lands near its floor, a maintainer lands on Morton's plateau - and interpolates
   * between them rather than stepping. Treat them as a calibration of the ranges, not as evidence in
   * their own right, and change them by checking the endpoints still land, which the tests do.
   */
  // The goal base, before either moderator. Cut sits low on purpose: the moderators are what carry
  // it up the band, so an unremarkable dieter is not handed a contest-prep number.
  var PROTEIN_BASE_G_PER_KG_LBM = { cut: 2.05, maintain: 2.00, gain: 1.85 };
  // The evidence band per goal. Cut is Helms 2014's 2.3-3.1 with room below it for the higher-body-fat
  // case the review does not cover; maintain and gain are Morton 2018's plateau and its CI, converted
  // to a lean-mass basis at a typical body composition.
  var PROTEIN_BAND_G_PER_KG_LBM = { cut: [2.0, 3.1], maintain: [1.8, 2.4], gain: [1.8, 2.4] };
  // Leanness. Full credit at 10% body fat for men and 18% for women, falling away by 0.03 g/kg of
  // lean mass per point above it. The 8-point sex offset is the same one rateGuidance already uses
  // for its "lean dieter" test (12% vs 20%), so the two agree about who counts as lean.
  var PROTEIN_LEAN_ANCHOR_BF = { male: 10, other: 18 };
  var PROTEIN_LEAN_MAX_ADJ = 0.45, PROTEIN_LEAN_SLOPE = 0.03;
  // Deficit severity, as a share of expenditure. Nothing below 10% - that is a rounding error of a
  // deficit - rising to the full adjustment at 30%, which is about as steep as a deficit gets before
  // rate guidance starts objecting on its own.
  var PROTEIN_DEFICIT_MAX_ADJ = 0.40, PROTEIN_DEFICIT_MIN_PCT = 0.10, PROTEIN_DEFICIT_FULL_PCT = 0.30;

  function proteinLeanAdj(p) {
    var bf = p.bodyFatPct;
    if (bf == null || isNaN(bf)) return 0;
    var anchor = p.sex === 'male' ? PROTEIN_LEAN_ANCHOR_BF.male : PROTEIN_LEAN_ANCHOR_BF.other;
    // Leaner than the anchor earns no MORE than full credit: below it the muscle is already as
    // exposed as the review describes, and extrapolating a slope past its own data is how a model
    // invents numbers.
    return clamp(PROTEIN_LEAN_MAX_ADJ - (bf - anchor) * PROTEIN_LEAN_SLOPE, -PROTEIN_LEAN_MAX_ADJ, PROTEIN_LEAN_MAX_ADJ);
  }
  // How hard the PLANNED deficit is, as a fraction of expenditure. Read off the goal and rate rather
  // than off today's calories: cycling moves a single day by a fifth either way, and a protein target
  // that swung with it would be noise, not adaptation. Formula TDEE, not the learned one, so this
  // stays a pure function of the profile.
  function proteinDeficitPct(p) {
    if (p.goalType !== 'cut') return 0;
    var tdee = tdeeFromProfile(p);
    if (!(tdee > 0)) return 0;
    return clamp(Math.abs(goalDailyDelta('cut', p.rateKgPerWeek)) / tdee, 0, 1);
  }
  function proteinDeficitAdj(p) {
    var pct = proteinDeficitPct(p);
    if (pct <= PROTEIN_DEFICIT_MIN_PCT) return 0;
    var span = PROTEIN_DEFICIT_FULL_PCT - PROTEIN_DEFICIT_MIN_PCT;
    return clamp((pct - PROTEIN_DEFICIT_MIN_PCT) / span, 0, 1) * PROTEIN_DEFICIT_MAX_ADJ;
  }

  /* What the research would put this person on today, and why.
   *
   * Returns null when body fat is unknown: both moderators and the reference mass are expressed in
   * fat-free terms, and a model that cannot see body composition is not adapting to it - it is
   * guessing. The UI says so and asks for a reading rather than quietly inventing a figure.
   */
  function proteinRecommendation(p) {
    if (!p || !(p.weightKg > 0)) return null;
    var bf = p.bodyFatPct;
    if (bf == null || isNaN(bf)) return null;
    var goal = PROTEIN_BASE_G_PER_KG_LBM[p.goalType] != null ? p.goalType : 'maintain';
    var lean = proteinLeanAdj(p), deficit = proteinDeficitAdj(p);
    var band = PROTEIN_BAND_G_PER_KG_LBM[goal];
    var raw = PROTEIN_BASE_G_PER_KG_LBM[goal] + lean + deficit;
    var gPerKg = clamp(raw, band[0], band[1]);
    var refKg = proteinReferenceKg(p);
    return {
      gPerKgLBM: round(gPerKg, 2),
      grams: Math.round(gPerKg * refKg),
      referenceKg: round(refKg, 2),
      band: { min: band[0], max: band[1], clamped: Math.abs(raw - gPerKg) > 1e-9 },
      deficitPct: round(proteinDeficitPct(p), 3),
      parts: { base: PROTEIN_BASE_G_PER_KG_LBM[goal], leanness: round(lean, 2), deficit: round(deficit, 2) },
    };
  }

  // A typed gram target is held inside the same evidence band the g/kg slider lives in, expressed
  // against the SAME reference mass (lean when body fat is known). The band is wider than the
  // slider on purpose - the slider is the guided path, an exact figure is the deliberate one, and
  // somebody with a very high burn has good reason to sit above 3.1 g/kg lean - but it still stops
  // a typo (1820 instead of 182) from becoming a target no kcal budget can hold.
  var PROTEIN_MANUAL_MIN_G_PER_KG_LBM = 1.2;
  var PROTEIN_MANUAL_MAX_G_PER_KG_LBM = 4.0;
  // The gram range a typed protein target is accepted in, for this profile. The UI shows it and
  // clamps to it; proteinGrams clamps again so a value from an older build can't escape the band.
  function proteinManualBounds(p) {
    var ref = proteinReferenceKg(p || {});
    if (!(ref > 0)) return null;
    return {
      min: Math.round(PROTEIN_MANUAL_MIN_G_PER_KG_LBM * ref),
      max: Math.round(PROTEIN_MANUAL_MAX_G_PER_KG_LBM * ref),
      referenceKg: round(ref, 2),
    };
  }
  /* The three ways a protein target can be set, in precedence order.
   *
   *   grams   - a figure you typed, HELD: it does not move when the scale or the plan does.
   *   adaptive- proteinRecommendation, re-read every time targets are built, so body fat and deficit
   *             carry it on their own.
   *   perkg   - you pick the coefficient, lean mass scales it. The original behaviour, and the
   *             DEFAULT for anybody whose profile predates proteinMode: switching existing users to
   *             adaptive would silently move their protein, which is not a migration's job.
   *
   * proteinMode is the explicit answer; a held gram figure still wins over it, so a user who types a
   * number while in adaptive mode gets the number rather than being quietly overruled.
   */
  function proteinMode(p) {
    if (!p) return 'perkg';
    if (p.proteinManualG) return 'grams';
    if (p.proteinMode === 'adaptive' || p.proteinMode === 'perkg') return p.proteinMode;
    return 'perkg';
  }
  // Evidence-based protein: manual gram target, else the adaptive model, else user's g/kg lean.
  function proteinGrams(p) {
    if (p.proteinManualG) {
      var g = Math.round(+p.proteinManualG);
      if (!isFinite(g)) return Math.round(defaultProteinPerKgLBM(p.goalType) * proteinReferenceKg(p));
      var b = proteinManualBounds(p);
      return b ? clamp(g, b.min, b.max) : g;
    }
    if (p.proteinMode === 'adaptive') {
      // No body-fat reading, no adaptation: fall through to the g/kg path rather than pretend.
      var rec = proteinRecommendation(p);
      if (rec) return rec.grams;
    }
    var gPerKg = p.proteinGPerKgLBM || defaultProteinPerKgLBM(p.goalType);
    return Math.round(gPerKg * proteinReferenceKg(p));
  }

  // The day's fibre allowance costs calories, and the carb target has to leave room for it.
  //
  // UK labels declare carbohydrate EXCLUDING fibre and count fibre at 2 kcal/g (Reg. 1169/2011
  // Annex XIV), and the app logs food the same way: carbs and fibre are separate columns, and an
  // entry's calories already include its fibre. So a carb target of (kcal - protein - fat) / 4
  // hands the fibre calories out twice, once as carbs and once as the fibre they actually are.
  // Eat to that split and the macro meters still show headroom after the calorie ring has emptied
  // - by 2 kcal for every gram of fibre eaten, which is the whole day's fibre by bedtime.
  // Reserving the fibre allowance up front is what makes the ring and the meters run out together.
  function fiberReserveKcal(kcal) { return fiberTarget(kcal).min * 2; }

  // Macro split from a kcal budget. No ranges (removed by design).
  // When protein + floor fat (+ the fibre allowance) cannot fit inside the kcal budget, reconcile:
  // trim fat down to the 0.5 g/kg hard minimum first, then trim protein, and flag the result as
  // squeezed so the UI can warn that the target sits at the safety floor and the desired rate may
  // be unachievable.
  function macrosFromKcal(kcal, profile) {
    var protein_g = proteinGrams(profile);
    var fatPct = DIET_STYLE_FAT_PCT[profile.dietStyle] || DIET_STYLE_FAT_PCT.balanced;
    var fatFloor = FAT_FLOOR_G_PER_KG * profile.weightKg;
    var fat_g = Math.max(fatFloor, (kcal * fatPct) / 9);
    var fiberKcal = fiberReserveKcal(kcal);
    var squeezed = false;
    if (protein_g * 4 + fat_g * 9 + fiberKcal > kcal) {
      squeezed = true;
      var fatMin = FAT_HARD_MIN_G_PER_KG * profile.weightKg;
      fat_g = Math.max(fatMin, (kcal - protein_g * 4 - fiberKcal) / 9);
      if (protein_g * 4 + fat_g * 9 + fiberKcal > kcal) {
        protein_g = Math.max(0, Math.floor((kcal - fat_g * 9 - fiberKcal) / 4));
      }
    }
    // Carbs are derived from the ROUNDED calories, protein and fat: the exact rule applyKcalDelta uses
    // to build each day from this target. Deriving them from the unrounded fat here meant a fresh plan
    // could say 109 g on setup and Progress while every day built from it said 108 g.
    var kR = round(kcal), pR = Math.round(protein_g), fR = round(fat_g);
    var carbs_g = Math.max(0, (kR - pR * 4 - fR * 9 - fiberReserveKcal(kR)) / 4);
    var out = { kcal: kR, protein_g: pR, fat_g: fR, carbs_g: round(carbs_g) };
    if (squeezed) out.squeezed = true;
    return out;
  }

  // Adequate daily fiber, scaled to the day's calories (~12 g per 1000 kcal),
  // kept in a realistic, achievable band (18–38 g). `min` is the goal to aim for.
  function fiberTarget(kcal) {
    var goal = Math.round(clamp((kcal / 1000) * 12, 18, 38));
    return { min: goal, max: goal + 10 };
  }

  // ---------------------------------------------------------------------------
  // Energy density stamp
  //
  // Every logged food carries `nq.ed`: its kcal per 100 g. The estimate audit below reads it to tell
  // whether an AI figure disagrees with something measured, so it outlives the Density Score that
  // used to share the record. Null below 5 kcal or with no weight, where the division means nothing.
  function edStamp(kcal, grams) {
    kcal = +kcal || 0; grams = +grams || 0;
    if (kcal < 5 || !(grams > 0)) return null;
    return { ed: kcal / grams * 100 };
  }

  // ---------------------------------------------------------------------------
  // Fibre we do not know yet
  //
  // Missing fibre used to be stored as 0, which is a claim ("this food has none") nobody made. An
  // item now carries `fiberUnknown` when its source simply did not say, and Premium fills it in with
  // one cheap model call. Zero-carb foods (meat, fish, eggs, oils, most cheese) have no fibre to
  // find, so they are settled for free and never reach the model.
  function needsFibre(o) {
    o = o || {};
    if (!o.fiberUnknown || o.is_alcohol) return false;
    return (+o.kcal || 0) >= 20 && (+o.carbs || 0) >= 2;
  }
  // Hold a model's fibre figure to what the food can plausibly carry. Fibre is 2 kcal/g, so more than
  // 20% of the portion's energy as fibre is implausible outside bran, and it can never outweigh the
  // food itself. Returns null for anything unusable so the caller leaves the food unestimated.
  function clampFibre(f, o) {
    o = o || {};
    if (f == null || f === '' || !isFinite(+f) || +f < 0) return null;
    var v = +f, kcal = +o.kcal || 0, grams = +o.grams || 0;
    if (kcal > 0) v = Math.min(v, kcal * 0.1);
    if (grams > 0) v = Math.min(v, grams * 0.45);
    return Math.round(v * 10) / 10;
  }
  // Which of a day's entries are waiting on a fibre estimate, as a STABLE key (update() deep-clones state, so the array identity changes on
  // every write and only the set of ids is a real trigger).
  function pendingFibreIds(entries, date) {
    return (entries || [])
      .filter(function (e) { return e && e.date === date && e.fiber_pending && !e.is_alcohol; })
      .map(function (e) { return e.id; })
      .sort()
      .join(',');
  }

  // ---------------------------------------------------------------------------
  // Re-estimating a logged entry from a photo taken later.
  //
  // People log a plan. "Chicken katsu curry, 780 kcal" goes in at half past four because that is
  // what they intend to order, and the thing that actually turns up is bigger, or drier, or came
  // with chips. The diary entry is a forecast until the food exists, and the moment it does exist
  // there is a photograph available that settles it.
  //
  // These two are the pure half of that: which entries the offer is worth making on, and how the
  // existing entry gets described back to the estimator. They live here rather than inside the
  // React component because the phrasing IS the behaviour: this string is the only thing telling
  // the model what the user already believed, and a silently empty or malformed one turns a
  // re-estimate into a blind first guess with no way to notice.

  /* Only an AI estimate. This started out offered on anything you had eaten, on the reasoning that
     planning ahead is not something only the estimator gets used for, and that was the wrong trade.
     A barcode, a scanned label and a database pick are MEASURED: the figures came off the packet.
     Re-deriving those from a photograph of the plate replaces a known number with a guess, which is
     the one direction this feature must never move a diary in. The offer belongs where the existing
     number is itself an estimate, and a second look can only help.

     Alcohol is out for a different reason: its calories are split across carbs and fat by a slider
     rather than estimated, so overwriting them with a meal estimate would quietly undo that split.

     An entry that has already been photo-updated keeps its `ai_estimate` source, so a plate that
     came out wrong twice can be re-shot. */
  function photoUpdatable(entry) {
    return !!entry && !entry.is_alcohol && (entry.ref_type || 'food') === 'food'
      && entry.source === 'ai_estimate';
  }

  // The entry as one plain sentence: what they called it, how much of it, and the numbers they are
  // currently carrying. Zero and missing macros are dropped rather than sent as "0 g protein",
  // which reads to a model as a measured zero instead of a blank.
  function priorEstimateBrief(entry) {
    if (!entry) return '';
    var name = String(entry.name || '').trim();
    if (!name) return '';
    var m = entry.computed_macros || {};
    var qty = String(entry.qty_label || '').trim();
    var parts = [];
    var kcal = Math.round(Math.max(0, +m.kcal || 0));
    if (kcal > 0) parts.push(kcal + ' kcal');
    [['protein', m.protein], ['carbs', m.carbs], ['fat', m.fat], ['fibre', m.fiber]].forEach(function (p) {
      var v = +p[1] || 0;
      if (v > 0) parts.push(round(v, 1) + ' g ' + p[0]);
    });
    return '"' + name + '"' + (qty ? ' (' + qty + ')' : '') + (parts.length ? ': ' + parts.join(', ') : '') + '.';
  }

  // ---------------------------------------------------------------------------
  // Eating out: a forecast from the menu, settled by a photo of the plate (design-plans/47).
  //
  // A dish picked off a menu is logged at once, so the day is right even if nobody ever takes the
  // photo, and it carries `est_ctx`: what the menu said about it. When the plate arrives, the two
  // halves answer different questions. The menu says WHAT the dish is (its parts, how it was
  // cooked, the butter and aioli printed under the name). The photo says HOW MUCH. The research
  // behind this is in the plan; the short version is that a photo is weakest on composition and a
  // menu has no portion at all, so neither should be asked the other's question.
  //
  // A published chain figure is the exception that keeps this honest. It was MEASURED, and a photo
  // is a worse instrument than the chain's lab, so the photo only moves it where it can see a
  // difference: an extra side, a missing part, food already gone.

  // Logged from a menu, and not yet settled by a photo of the plate.
  function isMenuForecast(entry) {
    return photoUpdatable(entry) && !!(entry.est_ctx && entry.est_ctx.kind === 'menu') && !entry.photo_updated_at;
  }

  // Which settle prompt this entry gets: 'published' (a measured chain figure), 'menu' (an estimate
  // made from the menu) or 'plain' (any other AI estimate, which keeps the original wording).
  function settleKind(entry) {
    var c = entry && entry.est_ctx;
    if (!c || c.kind !== 'menu') return 'plain';
    return c.published ? 'published' : 'menu';
  }

  // The words worth matching against the UK food tables and the user's own corrected foods: the
  // dish's name, what the menu said it was made of, and anything they typed.
  function settleWords(entry, note) {
    var c = (entry && entry.est_ctx) || {};
    return [entry && entry.name, c.description, note].filter(function (s) { return String(s || '').trim(); }).join(' ').trim();
  }

  /* The context for a settle call, without the per-user hints (those need the diary and the food
     tables, so the app appends them). `opts.photos` is how many photos are attached and `opts.note`
     is what they typed. For an entry with no menu context this returns, word for word, what the
     re-estimate always sent, so every other AI estimate behaves exactly as it did. */
  function settlePrompt(entry, opts) {
    opts = opts || {};
    var brief = priorEstimateBrief(entry);
    var note = String(opts.note || '').trim();
    var shot = (+opts.photos || 0) === 1 ? 'The attached photo shows the real food and settles this' : 'The attached photos show the real food and settle this';
    var chain = ' If a UK chain is named (e.g. Nando\'s, Wagamama, Pret, Greggs, Wetherspoons), anchor to that chain\'s PUBLISHED nutrition for the named item(s), adjusting for size and add-ons.';
    var kind = settleKind(entry);
    if (kind === 'plain') {
      return 'Context: food or drink consumed in England. This is a RE-ESTIMATE of something already in the user\'s food diary.'
        + ' They logged it earlier, before eating, as a plan or a guess, and have now photographed what actually turned up.'
        + (brief ? ' What their diary currently says: ' + brief : '')
        + ' ' + shot + ': work out the portion and the components from the photo rather than from those figures.'
        + ' Treat what they logged as what they EXPECTED rather than as a measurement, and correct it wherever the photo disagrees, downwards as readily as upwards.'
        + ' Where the photo genuinely cannot show something they clearly had (oil or butter in a sauce, a drink out of frame, a side they have already finished), keep it.'
        + ' Keep the name they gave it unless the photo shows a different dish.'
        + (note ? ' They add: "' + note + '"' : '')
        + chain;
    }
    var c = entry.est_ctx;
    var place = String(c.place || '').trim();
    var desc = String(c.description || '').trim();
    var where = [c.section ? 'listed under "' + c.section + '"' : '', c.price ? 'priced ' + c.price : ''].filter(Boolean).join(', ');
    var lo = Math.round(+c.kcal_low || 0), hi = Math.round(+c.kcal_high || 0);
    var s = 'Context: food or drink consumed in England, at a restaurant. This is a RE-ESTIMATE of a dish already in the user\'s food diary.'
      + ' They chose it from the menu' + (place ? ' at ' + place : '') + ' and logged it before it arrived. ' + shot + '.'
      + (brief ? ' What their diary currently says: ' + brief : '')
      + (desc ? ' The menu\'s own description of it: "' + desc + '"' + (where ? ' (' + where + ').' : '.') : (where ? ' On the menu it is ' + where + '.' : ''));
    if (kind === 'published') {
      s += ' That figure is ' + (place || 'the chain') + '\'s PUBLISHED nutrition for this dish, which was measured, so start from it rather than re-deriving it.'
        + ' Adjust it only for differences you can actually see in the photo: a component added or missing, a portion clearly bigger or smaller than the standard one, or food already gone from the plate.'
        + ' Name each adjustment in that item\'s "assumption". If you can see no difference, return the published figures unchanged.';
    } else {
      s += ' That figure was estimated from the menu before anyone had seen the plate' + (lo > 0 && hi > lo ? ' (somewhere between ' + lo + ' and ' + hi + ' kcal)' : '') + '.'
        + ' Use the menu\'s description for WHAT is on the plate and how it was cooked, including any butter, cream, cheese, dressing or frying it names, because a photo cannot see those.'
        + ' Use the photo for HOW MUCH: the portion of each component, and anything on the plate that the description does not mention.'
        + ' Correct the diary figure wherever the photo disagrees, downwards as readily as upwards.';
    }
    s += ' Restaurant plates and bowls vary in size and are often bigger than a home dinner plate, so take your scale from the cutlery, glasses or table setting before you trust the plate.'
      + ' Keep the name they gave it unless the photo shows a different dish.'
      + (note ? ' They add: "' + note + '"' : '');
    return s;
  }

  /* YOUR PLATES COME FIRST. Every settled menu forecast is a dish whose real size we have seen, at a
     named place. The next time the same dish turns up on that place's menu, that figure beats a
     fresh forecast, for the same reason a label you scanned beats the UK tables.

     Matching is deliberately strict on the dish (the same words, sizes included, since "large" is
     the whole difference between two katsu curries) and loose on the place (any one name contained
     in the other), so a chain matches across its branches and "The Plough" matches "Plough, Harborne".
     The newest settle wins. */
  function placeTokens(s) {
    return String(s || '').toLowerCase().replace(/['’]/g, '').replace(/&/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
      .filter(function (w) { return w && !/^(the|restaurant|and|uk|ltd)$/.test(w); });
  }
  function samePlace(a, b) {
    a = placeTokens(a); b = placeTokens(b);
    if (!a.length || !b.length) return false;
    var short = a.length <= b.length ? a : b, long = a.length <= b.length ? b : a;
    return short.every(function (w) { return long.indexOf(w) !== -1; });
  }
  function dishKey(name) {
    return String(name || '').toLowerCase().replace(/['’]/g, '').replace(/\([^)]*\)/g, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
      .filter(Boolean).map(function (w) { return (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) ? w.slice(0, -1) : w; }).sort().join(' ');
  }
  function platesMemory(entries) {
    var out = [];
    (entries || []).forEach(function (e) {
      var c = e && e.est_ctx;
      if (!c || c.kind !== 'menu' || !c.settled || !c.settled.plate || !c.place) return;
      var p = c.settled.plate; if (!(+p.kcal > 0)) return;
      var key = dishKey(c.dish || e.name); if (!key) return;
      var hit = null;
      for (var i = 0; i < out.length; i++) if (out[i].key === key && samePlace(out[i].place, c.place)) { hit = out[i]; break; }
      var at = +c.settled.at || 0;
      if (!hit) { hit = { key: key, place: c.place, count: 0, at: -1 }; out.push(hit); }
      hit.count++;
      if (at >= hit.at) { hit.at = at; hit.plate = { kcal: Math.round(+p.kcal || 0), protein: +p.protein || 0, carbs: +p.carbs || 0, fat: +p.fat || 0, fiber: +p.fiber || 0 }; }
    });
    return out;
  }
  // The settled plate for this dish at this place, or null.
  function plateFor(memory, place, dish) {
    var key = dishKey(dish); if (!key || !place) return null;
    for (var i = 0; i < (memory || []).length; i++) {
      var m = memory[i];
      if (m.key === key && samePlace(m.place, place)) return m;
    }
    return null;
  }

  // A copy of an entry is not the meal that is about to arrive, so it does not carry the menu's
  // context (and with it the forecast marker and the free settle). Used by duplicate and copy-to.
  function copyableEntry(e, over) {
    var c = Object.assign({}, e, over || {});
    delete c.est_ctx;
    return c;
  }

  // Did the plate land inside the range the menu forecast gave? Null when there was no range.
  function rangeHit(ctx, kcal) {
    var lo = +(ctx && ctx.kcal_low) || 0, hi = +(ctx && ctx.kcal_high) || 0, k = +kcal || 0;
    if (!(hi > 0) || hi < lo || !(k > 0)) return null;
    return k >= lo && k <= hi;
  }

  // ---------------------------------------------------------------------------
  // How much of the diary is a guess, and how good are the guesses?
  //
  // An AI estimate is the one number in the diary nobody weighed, so three things follow from it:
  // the check-in should say how much of the intake it carries, an estimate that disagrees with a
  // food you have MEASURED (a label, a barcode, the UK tables) should be flagged against it, and the
  // same dish should not come out at 166 kcal one day and 173 the next.
  //
  // Everything keys on kcal per 100 g, which every entry carries as `nq.ed` (the same figure the
  // fibre and portion maths read), so a gram weight does not have to be parsed back out of a free-text
  // quantity label such as "1 burger bun (65 g)". Where it is missing the old grams/amount fields
  // are the fallback; where neither is there the entry simply takes no part.

  var MEASURED_SOURCES = { label: 1, off: 1, cofid: 1 };
  // Words that describe the portion or the cook's pride rather than the food. Cooking STATE words
  // (raw, fried, grilled...) are deliberately not here: "raw chicken" and "fried chicken" are
  // different densities, and a match across them is a false correction.
  var NAME_FILLER = /^(a|an|the|of|with|and|in|for|per|our|my|large|small|medium|big|regular|extra|homemade|fresh|plain|pack|portion|serving|slice|slices|piece|pieces|approx)$/;
  var NAME_STATE = /^(raw|cooked|fried|grilled|roasted|boiled|baked|dried|steamed|smoked)$/;

  function nameTokens(name) {
    var seen = {}, out = [];
    String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).forEach(function (w) {
      if (w.length < 2 || NAME_FILLER.test(w)) return;
      if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) w = w.replace(/s$/, '');
      if (!seen[w]) { seen[w] = 1; out.push(w); }
    });
    return out.sort();
  }
  function nameSubset(a, b) { // every token of a is in b
    for (var i = 0; i < a.length; i++) if (b.indexOf(a[i]) < 0) return false;
    return true;
  }
  /* Two names are the same food when their tokens are equal, or when the shorter has at least two
     tokens and sits wholly inside the longer ("frozen blackberries" in "frozen blackberries 500g").
     One shared word is never enough ("chicken" is not "chicken curry"), and two different cooking
     states cancel the match. Conservative on purpose: a wrong match hands someone a worse number. */
  function sameFood(a, b) {
    if (!a.length || !b.length) return false;
    var sa = a.filter(function (w) { return NAME_STATE.test(w); }), sb = b.filter(function (w) { return NAME_STATE.test(w); });
    if (sa.length && sb.length && sa.join() !== sb.join()) return false;
    if (a.join(' ') === b.join(' ')) return true;
    var small = a.length <= b.length ? a : b, big = a.length <= b.length ? b : a;
    return small.length >= 2 && nameSubset(small, big);
  }
  function median(xs) {
    if (!xs.length) return 0;
    var s = xs.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  // kcal per 100 g of a logged entry, or 0 when it cannot be told.
  function entryEd(e) {
    if (!e) return 0;
    var ed = e.nq ? +e.nq.ed : 0;
    if (ed > 0) return ed;
    var k = e.computed_macros ? +e.computed_macros.kcal : 0;
    if (e.unit === 'g' && +e.amount > 0 && k > 0) return k / +e.amount * 100;
    // Logged by the portion: the grams per portion that rode along when it was logged give the weight.
    if (e.unit === 'serv' && +e.amount > 0 && +e.serving_g > 0 && k > 0) return k / (+e.amount * +e.serving_g) * 100;
    return 0;
  }
  // A logged entry as a per-100 g profile. Macros ride on the entry's own kcal-to-density ratio, so
  // a half-portion entry and a double one give the same profile.
  function entryProfile(e) {
    var ed = entryEd(e), m = e.computed_macros || {}, k = +m.kcal || 0;
    if (!(ed > 0) || !(k > 0)) return null;
    var f = ed / k;
    return { kcal: ed, protein: (+m.protein || 0) * f, carbs: (+m.carbs || 0) * f, fat: (+m.fat || 0) * f, fiber: (+m.fiber || 0) * f };
  }
  function foldProfiles(list) {
    var out = {};
    ['kcal', 'protein', 'carbs', 'fat', 'fiber'].forEach(function (k) { out[k] = median(list.map(function (p) { return p[k]; })); });
    return out;
  }
  function plainEntry(e) { return e && !e.is_alcohol && (e.ref_type || 'food') === 'food'; }

  /* The two reference sets, built once per diary: foods you MEASURED (label, barcode, UK tables) and
     foods you have logged as an AI estimate at least twice. Each is keyed by its name tokens and
     carries the median per-100 g profile, so one odd entry does not move it. */
  function ownRefs(entries) {
    var measured = {}, guessed = {};
    (entries || []).forEach(function (e) {
      if (!plainEntry(e)) return;
      var measuredSrc = !!MEASURED_SOURCES[e.source];
      if (!measuredSrc && e.source !== 'ai_estimate') return;
      var pr = entryProfile(e), tk = nameTokens(e.name);
      if (!pr || !tk.length) return;
      var bag = measuredSrc ? measured : guessed, key = tk.join(' ');
      (bag[key] || (bag[key] = { name: e.name, tokens: tk, list: [] })).list.push(pr);
    });
    function fold(bag, min) {
      return Object.keys(bag).map(function (k) {
        var b = bag[k];
        return { name: b.name, tokens: b.tokens, n: b.list.length, per100: foldProfiles(b.list) };
      }).filter(function (r) { return r.n >= min; });
    }
    return { measured: fold(measured, 1), usual: fold(guessed, 2) };
  }
  function findRef(list, tokens) {
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!sameFood(tokens, r.tokens)) continue;
      var exact = tokens.join(' ') === r.tokens.join(' ');
      if (!best || (exact && !best.exact) || (exact === best.exact && r.n > best.r.n)) best = { r: r, exact: exact };
    }
    return best ? best.r : null;
  }
  function perGram(p) {
    return { kcal: p.kcal / 100, protein: p.protein / 100, carbs: p.carbs / 100, fat: p.fat / 100, fiber: p.fiber / 100, satfat: null, sugars: null, salt: null };
  }
  // The gap that earns a flag. Measured figures are your own packets, so the bar is low; a repeated
  // estimate is only a habit, so it has to disagree more before it overrules the model.
  var OWN_TOL_MEASURED = 0.15, OWN_TOL_USUAL = 0.12;

  /* Items of a fresh AI estimate that disagree with something you already know. Same shape as the
     UK-tables check (app/cofid.js) so the confirm screen can offer both the same way, and like it
     this only ever OFFERS: a weight you stated is never questioned, and grams stay the model's. */
  function ownCheck(refs, items) {
    var out = [];
    if (!refs) return out;
    (items || []).forEach(function (it, i) {
      var g = +it.grams || 0, kcal = +it.kcal || 0;
      if (g <= 0 || kcal <= 0 || it.userSpecified) return;
      var tk = nameTokens(it.name);
      if (!tk.length) return;
      var ai = kcal / g * 100;
      var pick = [[findRef(refs.measured, tk), OWN_TOL_MEASURED, 'measured'], [findRef(refs.usual, tk), OWN_TOL_USUAL, 'usual']];
      for (var k = 0; k < pick.length; k++) {
        var r = pick[k][0];
        if (!r || !(r.per100.kcal > 0)) continue;
        if (Math.abs(ai - r.per100.kcal) / r.per100.kcal <= pick[k][1]) return; // agrees with the best thing we know
        out.push({ i: i, name: it.name, kind: pick[k][2], ref: r.name, n: r.n, refKcal100: Math.round(r.per100.kcal),
          aiKcal100: Math.round(ai), high: ai > r.per100.kcal, profile: perGram(r.per100) });
        return;
      }
    });
    return out;
  }

  /* Looking back instead of forward: how do the estimates already in the diary sit against foods of
     the same name that were measured? Returns the matched rows and how they lean, or null when
     there are too few matches to say anything (a handful is noise, and noise read as a verdict is
     worse than silence). */
  function estimateAudit(entries, minMatches) {
    var refs = ownRefs(entries), rows = [];
    (entries || []).forEach(function (e) {
      if (!plainEntry(e) || e.source !== 'ai_estimate') return;
      var ed = entryEd(e), tk = nameTokens(e.name);
      if (!(ed > 0) || !tk.length) return;
      var r = findRef(refs.measured, tk);
      if (!r || !(r.per100.kcal > 0)) return;
      rows.push({ id: e.id, date: e.date, name: e.name, ref: r.name, aiKcal100: Math.round(ed), refKcal100: Math.round(r.per100.kcal), pct: (ed - r.per100.kcal) / r.per100.kcal * 100 });
    });
    if (rows.length < (minMatches || 3)) return null;
    var pcts = rows.map(function (r) { return r.pct; });
    return {
      n: rows.length, medianPct: round(median(pcts), 0),
      high: rows.filter(function (r) { return r.pct > 15; }).length,
      low: rows.filter(function (r) { return r.pct < -15; }).length,
      rows: rows.sort(function (a, b) { return Math.abs(b.pct) - Math.abs(a.pct); })
    };
  }

  /* How much of what was logged between two dates is an AI estimate, and which entries carry most
     of it. Alcohol and recipes are not estimates in this sense (alcohol is a slider over a known
     drink, a recipe is summed from its ingredients) so only `ai_estimate` counts. */
  function estimateShare(entries, startISO, endISO, topN) {
    var total = 0, est = 0, days = {}, estDays = {}, list = [];
    (entries || []).forEach(function (e) {
      if (!e || e.date < startISO || e.date > endISO) return;
      var k = e.computed_macros ? +e.computed_macros.kcal || 0 : 0;
      if (!(k > 0)) return;
      total += k; days[e.date] = 1;
      if (e.source === 'ai_estimate' && !e.is_alcohol) { est += k; estDays[e.date] = 1; list.push({ id: e.id, name: e.name, date: e.date, kcal: Math.round(k) }); }
    });
    var nDays = Object.keys(days).length;
    list.sort(function (a, b) { return b.kcal - a.kcal; });
    return {
      totalKcal: Math.round(total), estimatedKcal: Math.round(est),
      share: total > 0 ? est / total : 0, days: nDays, estimatedDays: Object.keys(estDays).length,
      perDay: nDays ? Math.round(est / nDays) : 0, count: list.length, top: list.slice(0, topN || 3)
    };
  }

  /* One plain paragraph for the check-in: how much of the intake is a guess, the entries carrying
     most of it, and (when there are enough measured matches to say) which way the guesses lean.
     Null when there is nothing worth saying: under a tenth of the log being estimated is not a
     reason to doubt the read, and a note on every check-in is a note nobody reads. */
  function estimateNote(share, audit) {
    if (!share || !(share.estimatedKcal > 0) || share.share < 0.1 || share.days < 3) return null;
    var pct = Math.round(share.share * 100);
    var out = 'About ' + pct + '% of what you logged this cycle (around ' + share.perDay + ' kcal a day) is an AI estimate, so that part of your intake is a best guess rather than weighed.';
    if (share.share >= 0.2 && share.top && share.top.length) {
      out += ' The biggest: ' + share.top.map(function (t) { return t.name + ' (' + t.kcal + ')'; }).join(', ') + '. Those are the ones worth a second look.';
    }
    if (audit && audit.n >= 3) {
      var m = Math.abs(audit.medianPct);
      out += m >= 10
        ? ' Against foods you have scanned or looked up, your estimates have run about ' + m + '% ' + (audit.medianPct > 0 ? 'high' : 'low') + ' (' + audit.n + ' matches).'
        : ' Against foods you have scanned or looked up, your estimates have landed within about 10% (' + audit.n + ' matches).';
    }
    return out;
  }

  /* The grams worth keeping from an AI item. The estimator now and then returns a count where grams
     belong ("1" for one chicken leg), and "1 g" at 690 kcal is 690 kcal per gram: fat is 9. Past that
     the weight is not a weight, so it is dropped and the entry is logged as a portion instead of
     carrying a quantity that will quietly mis-scale the next time someone edits it. */
  var MAX_KCAL_PER_G = 9.5;
  function aiGramsOk(grams, kcal) {
    var g = +grams || 0, k = +kcal || 0;
    if (!(g > 0)) return 0;
    if (k > 0 && k / g > MAX_KCAL_PER_G) return 0;
    return g;
  }

  // ---------------------------------------------------------------------------
  // What kind of food is this?
  //
  // Drives the icon on every diary row, and on a free account the colour of its tile too. Lives here
  // rather than in the UI because it is a pile of regexes over user-entered text, which is exactly
  // the kind of thing that quietly rots: someone adds "turkey mince" and it lands on the fallback.
  // Order matters. The first match wins, so the more specific patterns go first.
  function foodKind(name, isAlcohol) {
    if (isAlcohol) return 'drink';
    var n = String(name || '').toLowerCase();
    // DRINK first: "orange juice" and "banana smoothie" are drinks that happen to name fruit, so a
    // fruit rule running earlier would swallow them.
    // \bcola\b is deliberate. Without the word boundary "cola" matches inside "choCOLAte", which is
    // how chocolate spent its life being classified as a drink.
    if (/coffee|\btea\b|juice|\bwater\b|shake|smoothie|\bcola\b|lemonade|squash|milk|drink/.test(n)) return 'drink';
    if (/chicken|beef|steak|pork|bacon|ham|turkey|lamb|rib|sausage|fish|tuna|salmon|prawn|shrimp|mince|meat/.test(n)) return 'meat';
    if (/salad|veg|broccoli|spinach|kale|leaf|greens|tomato|carrot|pepper|mushroom|bean|lentil|\bpea\b|avocado|cucumber|fruit|apple|banana|berry|berries|orange/.test(n)) return 'plant';
    // GRAIN before EGG, so "egg noodles" and "egg fried rice" read as the carb they mostly are,
    // while "scrambled egg" still lands on egg. It also puts "sweet potato" here rather than in
    // sweets, which is where the word "sweet" would otherwise drag it.
    if (/bread|toast|rice|pasta|oat|cereal|bagel|roll|wrap|noodle|grain|granola|potato|pizza|burger|couscous|quinoa/.test(n)) return 'grain';
    if (/\begg/.test(n)) return 'egg';
    if (/cake|cookie|chocolate|candy|sweet|ice cream|donut|doughnut|biscuit|honey|sugar|crisps|pudding/.test(n)) return 'sweet';
    return 'dino';
  }

  // How a food's tile is coloured: its food type, or plainly neutral for alcohol (never graded).
  function foodTileTone(opts) {
    opts = opts || {};
    return opts.isAlcohol ? 'neutral' : 'kind';
  }

  // ---------------------------------------------------------------------------
  // Display decisions
  //
  // These used to live in the UI file, where nothing could test them, and every one of them has
  // been wrong at least once: blocks painted red for beating a target, a status colour borrowed
  // from a macro's identity hue, a meter that filled past its own goal. They are pure functions of
  // a value and a target, so they belong here with the rest of the maths.

  // How many blocks of a segmented meter are lit, and which of them are an overshoot.
  // `overIsFine` is the difference between "you have gone over your fat" and "you have beaten your
  // fibre target": only the first is worth colouring as a problem.
  function meterCells(value, target, opts) {
    opts = opts || {};
    var cells = opts.cells || 10;
    var scale = opts.scale || 1.15;
    // Coerced, because a missing or half-typed number reaching a meter must draw an empty track
    // rather than NaN blocks. Entry fields hand over '' and undefined more often than you would think.
    var v = isFinite(+value) ? +value : 0;
    var t = isFinite(+target) ? +target : 0;
    var denom = t > 0 ? t * scale : 0;
    var goal = Math.round(cells / scale);
    var lit = denom > 0 ? Math.round(clamp(v, 0, denom) / denom * cells) : 0;
    var over = (!opts.overIsFine && t > 0 && v > t) ? Math.max(0, lit - goal) : 0;
    return { cells: cells, lit: lit, goal: goal, over: over };
  }

  // opts.priorTdee: a recent, adaptively learned TDEE. When provided it replaces the formula TDEE,
  // so a goal change or profile edit builds on what the app has learned instead of resetting to Mifflin.
  function computeInitialTargets(profile, opts) {
    var bd = tdeeBreakdown(profile);
    var prior = (opts && opts.priorTdee != null && isFinite(+opts.priorTdee) && +opts.priorTdee > 0) ? round(+opts.priorTdee) : null;
    var baseTdee = prior != null ? prior : bd.tdee;
    var kcal = baseTdee + goalDailyDelta(profile.goalType, profile.rateKgPerWeek);
    if (profile.proteinManualG && profile.manualKcal) kcal = +profile.manualKcal; // fully manual override
    // Absolute health floor only, so the rate slider keeps reducing calories across its full range.
    if (kcal < kcalFloor(profile)) kcal = kcalFloor(profile);
    var out = macrosFromKcal(kcal, profile);
    out.estimatedTDEE = baseTdee;
    out.tdeeBreakdown = bd;
    out.source = prior != null ? 'formula+learned' : 'formula';
    return out;
  }

  // ---- calorie cycling: high, low and normal days, weekly total preserved ----
  // config: { enabled, highDays:[0..6 (0=Sun)], lowDays:[0..6], deltaPct, lowPct?, lowFatShare?,
  //           levels?: { weekday: 2 | -2 } (very high / very low), bigPct? (a very high day's size) }
  // Every weekday is high, low or normal, and the week always nets to the base target:
  //   - High days only: each high day gets +deltaPct and every other day pays for it evenly (the
  //     original behaviour, so a plan saved before low days existed reads exactly as it did).
  //   - High AND low days: the low days pay for the high ones and the normal days stay on the base
  //     target. That is the point of naming a low day: "my rest days pay for my big days, and the
  //     rest of the week is left alone". A low day gives at most lowPct of the base (default twice
  //     the boost, never past 35%), so four high days and one low day cannot turn that one day into
  //     a fast; what it cannot give moves on to the normal days, and the screen says so.
  //   - Low days only: each low day comes down by lowPct (default deltaPct) and hands what it saves
  //     to the normal days, so the days you train on go up without picking a single high day.
  // floorKcal: no day is ever taken below the floor. A paying day that would go through it clamps
  // AT the floor, the shortfall moves on (low days -> normal days), and if the week still cannot
  // cover the high days their bumps shrink so it nets to base anyway. With no floor a day still
  // cannot go below zero. A day listed as both high and low is high.
  var LOW_PCT_MAX = 0.35;
  // Very high and very low are the second step out. A very high day is a refeed-sized day (the
  // evidence puts those around maintenance, which from a typical cut is +25-35%); a very low day
  // pays twice a low day's share of the bill and may go deeper before it stops.
  var BIG_PCT_MAX = 0.5, DEEP_PCT_MAX = 0.4;
  function lowCapPct(config) {
    if (config.lowPct != null && isFinite(+config.lowPct)) return clamp(+config.lowPct, 0, LOW_PCT_MAX);
    return Math.min(LOW_PCT_MAX, 2 * (config.deltaPct || 0.15));
  }
  // How far past normal a weekday is, -2..2. highDays and lowDays say which way a day leans and are
  // what every older plan (and everything that only asks "is this a high day?") reads; `levels`
  // ({ weekday: 2 | -2 }) only ever says that a leaning day leans twice as far. So a plan saved
  // before levels existed reads exactly as it did, and a level left behind on a day that has since
  // gone normal means nothing.
  function cyclingLevel(config, weekday) {
    if (!config || !config.enabled) return 0;
    var hi = config.highDays || [], lo = config.lowDays || [];
    var lv = config.levels ? +config.levels[weekday] || 0 : 0;
    if (hi.indexOf(weekday) !== -1) return lv >= 2 ? 2 : 1;
    if (lo.indexOf(weekday) !== -1) return lv <= -2 ? -2 : -1;
    return 0;
  }
  // The size of a high day at each step, as a share of the base target.
  function highPctAt(config, level) {
    var pct = config.deltaPct || 0.15;
    if (level < 2) return pct;
    var big = config.bigPct != null && isFinite(+config.bigPct) ? +config.bigPct : 2 * pct;
    return clamp(Math.max(big, pct), 0, BIG_PCT_MAX);
  }
  // The most a low day at each step may give up, as a share of the base target.
  function lowCapAt(config, level) {
    var cap = lowCapPct(config);
    return level <= -2 ? Math.min(DEEP_PCT_MAX, 2 * cap) : cap;
  }
  // Share `owed` between payers in proportion to their weight, none past its own cap: a payer that
  // tops out hands the rest of its share on to the others (water-filling). Equal weights and caps
  // give everyone min(owed / n, cap), which is what the plan always did.
  function fillPayers(owed, payers) {
    var give = payers.map(function () { return 0; });
    var open = payers.map(function (_, i) { return i; });
    var left = owed;
    while (open.length && left > 0.005) {
      var wsum = 0;
      open.forEach(function (i) { wsum += payers[i].w; });
      var per = left / wsum;
      var capped = open.filter(function (i) { return payers[i].w * per >= payers[i].cap - 1e-9; });
      if (!capped.length) {
        open.forEach(function (i) { give[i] = payers[i].w * per; });
        left = 0;
        break;
      }
      capped.forEach(function (i) { give[i] = payers[i].cap; left -= payers[i].cap; });
      open = open.filter(function (i) { return capped.indexOf(i) === -1; });
    }
    return give;
  }
  // The whole week at once, with the reasons a day did not get what was asked for. Returns
  // { deltas[7], kinds[7] ('high'|'low'|'normal'), levels[7] (-2..2), asked[7] (what each high day
  //   asked for), bump, bumpAsked, lowGive, normalShare, floorLimited, lowCapped } or null when
  // nothing is shaping the week. bump / bumpAsked / lowGive describe a one-step day (the biggest
  // one present when there is no one-step day), for the sentences that name a single figure.
  // THE FLEX MODEL (design-plans/42/02), written by every edit made on the v3 screen (`flex: true`).
  // It is the rule MacroFactor's collaborative budget and Carbon's calorie planner use: the week's
  // total is fixed, a day you set is fixed at its own amount, and every other day "flexes", sharing
  // what is left evenly. `adj` ({ weekday: kcal }) fine-tunes a set day by hand; `keepDays` locks a
  // normal day so it stops flexing (Carbon's lock). Sizes: high +deltaPct, very high highPctAt(2),
  // low -lowPct (default deltaPct), very low twice that (max DEEP_PCT_MAX).
  // Two things it cannot do, and how it gives way, both flagged so the screen can stop the tap that
  // would cause them before it happens:
  //   - no day left to flex (every day set or kept) and the set days don't cancel: the bigger side
  //     is scaled down until they do (`unbalanced`).
  //   - a flex or set-low day would go under the floor: it stops at the floor and the high days
  //     shrink by the same proportion to pay for it (`floorLimited`).
  function lowSizeAt(config, level) {
    var p = config.lowPct != null && isFinite(+config.lowPct) ? clamp(+config.lowPct, 0, LOW_PCT_MAX) : (config.deltaPct || 0.15);
    return level <= -2 ? Math.min(DEEP_PCT_MAX, 2 * p) : p;
  }
  function flexWeek(config, baseKcal, floorKcal) {
    var levels = [], kinds = [];
    for (var d = 0; d < 7; d++) {
      var lv = cyclingLevel(config, d);
      levels.push(lv);
      kinds.push(lv > 0 ? 'high' : lv < 0 ? 'low' : 'normal');
    }
    var keep = config.keepDays || [], adj = config.adj || {};
    var flex = [], kept = [];
    levels.forEach(function (lv, i) { if (!lv) (keep.indexOf(i) !== -1 ? kept : flex).push(i); });
    var anySet = levels.some(function (lv) { return lv !== 0; });
    if (!anySet) return null;
    var room = Math.max(0, baseKcal - (floorKcal != null ? floorKcal : 0));
    var asked = levels.map(function (lv, i) {
      if (!lv) return 0;
      var pct = lv > 0 ? highPctAt(config, lv) : -lowSizeAt(config, lv);
      var a = (pct < 0 ? -1 : 1) * Math.round(Math.abs(baseKcal * pct)) + (+adj[i] || 0);
      // A set day keeps its side of the line and never goes through the floor.
      if (lv > 0) a = Math.max(1, a); else a = Math.max(-room, Math.min(-1, a));
      return a;
    });
    // A LOW day is measured from the days that flex, not from your usual day: it always sits its own
    // size below them. Measured from the usual day it could land exactly where the flex days did
    // (Fri and Sat +25% asking 197 each of four flex days, a -10% Sunday also -197) and a low day
    // nobody could see was low. So the flex days and the low days pay together, at one level N,
    // each low day its gap below it:  sum(high) + n_flex*N + sum(N - gap_i) = 0.
    var deltas = asked.slice(), floorLimited = false, unbalanced = false;
    var highs = [], lows = [];
    levels.forEach(function (lv, i) { if (lv > 0) highs.push(i); else if (lv < 0) lows.push(i); });
    var up = 0;
    highs.forEach(function (i) { up += asked[i]; });
    var gap = {}; lows.forEach(function (i) { gap[i] = -asked[i]; });
    var gapSum = 0; lows.forEach(function (i) { gapSum += gap[i]; });
    var sum = up - gapSum;
    var payF = flex.slice(), payL = lows.slice(), pinned = 0, N = 0, solved = false;
    // Solve, then pin anyone it would put through the floor AT the floor and solve again for the rest.
    for (var guard = 0; guard < 16 && !solved; guard++) {
      var n = payF.length + payL.length;
      if (!n) break;
      var g2 = 0; payL.forEach(function (i) { g2 += gap[i]; });
      N = -(up + pinned - g2) / n;
      var under = payF.filter(function () { return N < -room; }).concat(payL.filter(function (i) { return N - gap[i] < -room; }));
      if (!under.length) { solved = true; break; }
      floorLimited = true;
      under.forEach(function (i) {
        deltas[i] = -room; pinned -= room;
        payF = payF.filter(function (x) { return x !== i; }); payL = payL.filter(function (x) { return x !== i; });
      });
    }
    if (solved) {
      payF.forEach(function (i) { deltas[i] = N; });
      payL.forEach(function (i) { deltas[i] = N - gap[i]; });
    } else if (highs.length) {
      // Nobody left who can pay (all kept, or all at the floor): the high days give back the rest.
      var cover = -pinned, f = up > 0 ? Math.max(0, cover) / up : 1;
      if (!payF.length && !payL.length && !floorLimited) unbalanced = true;
      highs.forEach(function (i) { deltas[i] = asked[i] * f; });
    }
    var share = flex.length ? deltas[flex[0]] : 0;
    // Whole kcal that still add up: the remainder goes one kcal at a time to the first flex days.
    var ints = deltas.map(function (x) { return Math.round(x) || 0; });
    if (solved && payF.length) {
      var rest = 0;
      ints.forEach(function (x, i) { if (payF.indexOf(i) === -1) rest += x; });
      var per = Math.trunc(-rest / payF.length), rem = -rest - per * payF.length;
      payF.forEach(function (i) { var e = rem > 0 ? 1 : rem < 0 ? -1 : 0; ints[i] = per + e; rem -= e; });
    }
    // Scaling can leave a kcal or two of rounding; the biggest set day absorbs it so the week nets.
    var tot = ints.reduce(function (a, b) { return a + b; }, 0);
    if (tot) {
      var big = -1;
      levels.forEach(function (lv, i) { if (lv && (big < 0 || Math.abs(ints[i]) > Math.abs(ints[big]))) big = i; });
      if (big >= 0) ints[big] -= tot;
    }
    var one = function (sign) {
      for (var i = 0; i < 7; i++) if (levels[i] === sign) return i;
      for (var j = 0; j < 7; j++) if (levels[j] * sign > 0) return j;
      return null;
    };
    var h1 = one(1), l1 = one(-1);
    return {
      flex: true, deltas: ints, kinds: kinds, levels: levels, asked: asked.map(function (x) { return Math.round(x) || 0; }),
      flexDays: flex, keptDays: kept, setSum: sum, flexLevel: Math.round(share) || 0,
      bump: h1 == null ? 0 : ints[h1], bumpAsked: h1 == null ? 0 : Math.round(asked[h1]),
      lowGive: l1 == null ? 0 : -ints[l1] || 0,
      normalShare: flex.length ? ints[flex[flex.length - 1]] : 0,
      floorLimited: floorLimited, unbalanced: unbalanced, lowCapped: false,
    };
  }
  function cyclingWeek(config, baseKcal, floorKcal) {
    if (!config || !config.enabled) return null;
    if (config.flex) return flexWeek(config, baseKcal, floorKcal);
    var levels = [], kinds = [];
    for (var d = 0; d < 7; d++) {
      var lv = cyclingLevel(config, d);
      levels.push(lv);
      kinds.push(lv > 0 ? 'high' : lv < 0 ? 'low' : 'normal');
    }
    var H = [], L = [], N = [];
    levels.forEach(function (lv, i) { (lv > 0 ? H : lv < 0 ? L : N).push(i); });
    var nH = H.length, nL = L.length, nN = N.length;
    if (!nH && !nL) return null;
    var pct = config.deltaPct || 0.15;
    // The most any one day can give up before it reaches the floor (or zero, with no floor).
    var room = Math.max(0, baseKcal - (floorKcal != null ? floorKcal : 0));
    var deltas = [0, 0, 0, 0, 0, 0, 0], asked = [0, 0, 0, 0, 0, 0, 0];
    var normShare = 0, floorLimited = false, lowCapped = false;
    if (!nH) {
      // Low days only: they give, the normal days take. All seven low has nobody to take it.
      if (nN) {
        var want = baseKcal * (config.lowPct != null ? lowCapPct(config) : pct);
        var saved = 0;
        L.forEach(function (i) {
          var deep = levels[i] <= -2;
          var w = deep ? Math.min(2 * want, baseKcal * DEEP_PCT_MAX) : want;
          var g = Math.min(w, room);
          if (g < w) floorLimited = true;
          deltas[i] = -g; saved += g;
        });
        normShare = saved / nN;
        N.forEach(function (i) { deltas[i] = normShare; });
      }
    } else if (nN + nL) {
      var owed = 0;
      H.forEach(function (i) { asked[i] = baseKcal * highPctAt(config, levels[i]); owed += asked[i]; });
      var paid = 0;
      if (nL) {
        // The low days pay for the high ones, a very low day twice a low day's share.
        var payers = L.map(function (i) {
          var pctCap = baseKcal * lowCapAt(config, levels[i]);
          return { w: levels[i] <= -2 ? 2 : 1, cap: Math.min(pctCap, room), pctCap: pctCap };
        });
        var gives = fillPayers(owed, payers);
        L.forEach(function (i, k) {
          deltas[i] = -gives[k]; paid += gives[k];
          if (gives[k] >= payers[k].cap - 0.005 && owed - 0.005 > 0) {
            if (payers[k].pctCap <= room) lowCapped = lowCapped || gives[k] >= payers[k].pctCap - 0.005;
            else floorLimited = true;
          }
        });
        var left = owed - paid;
        if (left > 0.005 && nN) {
          var share = Math.min(left / nN, room);
          if (share < left / nN) floorLimited = true;
          normShare = -share;
          paid += share * nN;
        }
        if (left <= 0.005) lowCapped = false;   // nobody actually ran out
      } else {
        var s = Math.min(owed / nN, room);
        floorLimited = s < owed / nN;
        normShare = -s;
        paid = s * nN;
      }
      N.forEach(function (i) { deltas[i] = normShare; });
      // What the payers could not cover shrinks every high day by the same proportion.
      var f = owed > 0 && paid < owed - 0.01 ? paid / owed : 1;
      H.forEach(function (i) { deltas[i] = asked[i] * f; });
    }
    var one = function (sign) {
      var pick = null;
      for (var i = 0; i < 7; i++) if (levels[i] === sign) { pick = i; break; }
      if (pick == null) for (var j = 0; j < 7; j++) if (levels[j] * sign > 0) { pick = j; break; }
      return pick;
    };
    var h1 = one(1), l1 = one(-1);
    return {
      deltas: deltas.map(function (x) { return round(x) || 0; }),   // never -0
      kinds: kinds, levels: levels, asked: asked.map(function (x) { return round(x) || 0; }),
      bump: h1 == null ? 0 : round(deltas[h1]), bumpAsked: h1 == null ? 0 : round(asked[h1]),
      lowGive: l1 == null ? 0 : round(-deltas[l1]) || 0,
      normalShare: round(normShare) || 0, floorLimited: floorLimited, lowCapped: lowCapped,
    };
  }
  function cyclingDelta(config, weekday, baseKcal, floorKcal) {
    var w = cyclingWeek(config, baseKcal, floorKcal);
    return w ? w.deltas[weekday] : 0;
  }
  // What a weekday IS under a plan, independent of its number: with low days in the week a normal
  // day can go UP (taking what the low days save) and with high days only it goes DOWN, and neither
  // makes it a high or a low day. Anything that names a day - the Today card, the weight chart's
  // note about the morning after a big day - reads this rather than the sign of the delta.
  function cyclingKind(config, weekday) {
    if (!config || !config.enabled) return null;
    var hi = config.highDays || [], lo = config.lowDays || [];
    if (!hi.length && !lo.length) return null;
    return hi.indexOf(weekday) !== -1 ? 'high' : lo.indexOf(weekday) !== -1 ? 'low' : 'normal';
  }

  // The high/low plan is a DATED setting, not a global one. A day you have already eaten was run
  // under whatever plan was in force that morning, so re-reading it against a plan you set today
  // would rewrite history: yesterday's low day silently becomes a high day you "missed".
  // `history` is the append-only record of the plan, ascending: [{ effective_date, enabled,
  // highDays, lowDays, deltaPct }]. A day takes the last entry effective on or before it; effective_date
  // null means "since the beginning", which is how the plan in force before the app started
  // recording changes is carried. No history at all falls back to `current` (existing state).
  function cyclingOn(current, history, dateISO) {
    if (!history || !history.length) return current || null;
    var hs = history.filter(function (h) { return !!h; })
      .slice().sort(function (x, y) { return (x.effective_date || '') < (y.effective_date || '') ? -1 : 1; });
    var chosen = null;
    for (var i = 0; i < hs.length; i++) {
      if (!dateISO || !hs[i].effective_date || hs[i].effective_date <= dateISO) chosen = hs[i];
    }
    return chosen || hs[0] || current || null;
  }

  // The history is written in the order changes were MADE, and a change always says "from this
  // day on". So an entry written later with an earlier date supersedes everything dated on or after
  // it. Sorting alone cannot see that: a change saved while a phone's clock ran two days ahead dated
  // itself the 31st, every edit after the clock was put right dated itself earlier, and the sorted
  // history went on handing the 31st onward to the stale plan - an "Even" week showing a high
  // Saturday and a low Sunday nobody had picked. Undated (open-start) entries never supersede.
  // Returns a new array; entries are not copied.
  function cyclingHistoryTidy(history) {
    var kept = [];
    (history || []).forEach(function (h) {
      if (!h) return;
      if (h.effective_date) {
        kept = kept.filter(function (k) { return !k.effective_date || k.effective_date < h.effective_date; });
      }
      kept.push(h);
    });
    return kept;
  }

  function weekdayOfISO(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay(); }

  // The base target in force ON a day. Targets are already a dated, append-only ledger, but reading
  // only the newest lets a target set today restate every day already eaten this cycle: the same
  // rewriting of history the plan history exists to stop, arriving through the base instead of the
  // shape. Raising the target mid-cycle would move yesterday's bar and, with it, the surplus or
  // deficit the carryover has already banked against it.
  // Array order is the tiebreak, so same-day targets resolve exactly as taking the newest does
  // (a goal change writes a second entry dated the same day as the formula one it replaces).
  // A day before any target existed takes the earliest: the first bar there ever was.
  function targetOn(targets, dateISO) {
    if (!targets || !targets.length) return null;
    var chosen = null;
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      if (!t) continue;
      if (!dateISO || !t.effective_date || t.effective_date <= dateISO) chosen = t;
    }
    return chosen || targets[0] || null;
  }

  // The cycling delta a day actually carries: its own plan's high/low shape, plus any mid-window
  // rebalance recorded on that plan (see cyclingSpread). Both are read from the plan in force ON the
  // day, so the number a past day carries never changes.
  function cyclingDeltaOn(current, history, dateISO, baseKcal, floorKcal) {
    var p = cyclingOn(current, history, dateISO);
    if (!p) return 0;
    // A plan that turned cycling OFF mid-window still owes the rest of that window its rebalance,
    // so the spread is read even when there is no high/low shape left to apply it to.
    var d = p.enabled ? cyclingDelta(p, weekdayOfISO(dateISO), baseKcal, floorKcal) : 0;
    // The rebalance is bounded at BOTH ends: spreadFrom is the first day it was allowed to touch,
    // spreadUntil the last. The lower bound is what keeps a day already eaten locked when the
    // correction is worked out later than the change itself (the migration back-fill does exactly
    // that), since the entry is in force from its effective_date but the days between that and the
    // day the rebalance was solved have already been eaten. Entries recorded before spreadFrom
    // existed were always solved on the change day, so no lower bound is the right reading of them.
    var from = p.spreadFrom || null;
    if (p.spreadKcal && (!from || dateISO >= from) && (!p.spreadUntil || dateISO <= p.spreadUntil)) d += p.spreadKcal;
    return round(d);
  }

  // The kind of day (high / low / normal) a date was under the plan in force ON it.
  function cyclingKindOn(current, history, dateISO) {
    return cyclingKind(cyclingOn(current, history, dateISO), weekdayOfISO(dateISO));
  }

  // What a mid-window plan change owes the days it has left.
  // Changing the shape of your week partway through leaves the week lopsided: three low days already
  // eaten under the old plan, then every remaining day made high, and the week no longer nets to the
  // base target. Nothing can be done about the days already eaten, so the correction goes where it
  // still can: the difference is spread evenly across the days left in the window (the change day
  // included), and the week lands where it was meant to.
  //   opts: { cycling, cyclingHistory (INCLUDING the new entry, minus its spread), changeDate,
  //           settleFrom (first day that may carry the correction, default changeDate),
  //           windowStart (first day of the current check-in window), windowDays (how many days
  //           it runs, to the day before the next check-in; 7 if omitted), baseKcal, floorKcal }
  // Returns { spreadKcal, from, until }: record all three on the new history entry, so the
  // correction stays attached to the window it was computed for and reaches neither a day outside
  // it nor a day already eaten.
  // A change landing on (or before) the window start owes nothing: the new plan runs the whole
  // window and is neutral over it by construction.
  // settleFrom exists because the change and the working-out are not always the same day. Editing
  // the plan in the app settles it there and then, so the two coincide; a rebalance recovered later
  // (the migration back-fill) must not reach back over the days eaten in between, so it settles
  // from today over what is genuinely left. Solving over fewer days makes each share bigger, which
  // is the honest answer: the days that can still absorb it are the only ones that will.
  function cyclingSpread(opts) {
    var ws = opts.windowStart, cd = opts.changeDate, base = +opts.baseKcal || 0;
    var from = opts.settleFrom || cd;
    // The window runs to the day before the next check-in, which the caller knows and a fixed week
    // does not: a cycle bending back onto the chosen check-in day can be five days or eleven.
    var n = (opts.windowDays > 0) ? Math.round(opts.windowDays) : 7;
    var until = ws ? shiftISOdays(ws, n - 1) : null;
    if (!ws || !cd || !from || cd <= ws || from > until || !base) return { spreadKcal: 0, from: from, until: until };
    var total = 0, remaining = 0;
    for (var i = 0; i < n; i++) {
      var day = shiftISOdays(ws, i);
      total += cyclingDeltaOn(opts.cycling, opts.cyclingHistory, day, base, opts.floorKcal);
      if (day >= from) remaining++;
    }
    if (!remaining || !total) return { spreadKcal: 0, from: from, until: until };
    // One day left to absorb a whole week's lopsidedness would be a wild swing, so the share is
    // capped at the boost slider's own ceiling. The floor still applies underneath (composeDayTarget).
    var cap = Math.abs(base) * 0.35;
    return { spreadKcal: round(clamp(-total / remaining, -cap, cap)), from: from, until: until };
  }

  // ---- carryover (aggressive): bank yesterday's surplus/deficit into today ----
  function carryover(prevTargetKcal, prevConsumedKcal, capKcal) {
    var cap = capKcal == null ? 500 : capKcal;
    return round(clamp(prevTargetKcal - prevConsumedKcal, -cap, cap));
  }

  // ---- carryover (dispersed): spread the cycle's accumulated surplus/deficit
  // evenly across the remaining days of the check-in cycle (incl. today) ----
  function carryoverDispersed(accumulatedKcal, remainingDays, capKcal) {
    var cap = capKcal == null ? 500 : capKcal;
    var n = remainingDays < 1 ? 1 : remainingDays;
    return round(clamp(accumulatedKcal / n, -cap, cap));
  }

  // Apply a kcal delta to a base target, holding protein & fat, flexing carbs.
  // Carbs are rebuilt from the day's own calorie figure rather than nudged, so the fibre allowance is
  // reserved here on exactly the same terms as in macrosFromKcal (see fiberReserveKcal): a high day
  // buys a little more fibre room, a low day a little less, and either way the calorie ring and the
  // macro meters empty together. This is also what quietly repairs a target saved by an older build.
  function applyKcalDelta(base, deltaKcal) {
    var kcal = Math.max(0, base.kcal + deltaKcal);
    var carbs_g = Math.max(0, (kcal - base.protein_g * 4 - base.fat_g * 9 - fiberReserveKcal(kcal)) / 4);
    return { kcal: round(kcal), protein_g: base.protein_g, fat_g: base.fat_g, carbs_g: round(carbs_g), deltaKcal: round(deltaKcal) };
  }

  // ---- trend + adaptive ----
  // Gap-aware EMA: a 5-day gap between weigh-ins decays the trend as five daily steps would
  // (effAlpha = 1 - (1-alpha)^gapDays), so sparse weighing can't freeze the trend in the past.
  // Non-ISO or same-day dates fall back to a single step, matching the old behaviour.
  // TREND_ALPHA is the app's ONE smoothing: the chart's trend line, the stored trend_weight and the
  // check-in's cycle means all use it, so "your trend weight" is a single number wherever it appears.
  var TREND_ALPHA = 0.3;
  function trendSeries(entries, alpha) {
    alpha = alpha == null ? TREND_ALPHA : alpha;
    var out = [], trend = null, prevDate = null;
    for (var i = 0; i < entries.length; i++) {
      var w = entries[i].weightKg;
      if (trend == null) trend = w;
      else {
        var gap = prevDate != null ? daysBetweenISO(prevDate, entries[i].date) : 1;
        if (!isFinite(gap) || gap < 1) gap = 1;
        var effAlpha = 1 - Math.pow(1 - alpha, gap);
        trend = trend + effAlpha * (w - trend);
      }
      prevDate = entries[i].date;
      out.push({ date: entries[i].date, weightKg: w, trendKg: round(trend, 2) });
    }
    return out;
  }

  // A logged day with under 60% of its target is treated as incomplete (forgot to finish logging),
  // and excluded from intake averages, carryover maths and "days logged" coverage counts.
  function isCompleteDay(kcalLogged, targetKcal) {
    var k = +kcalLogged || 0;
    if (k <= 0) return false;
    var t = +targetKcal || 0;
    if (t <= 0) return true; // nothing to judge against, count any logged day
    return k >= t * COMPLETE_DAY_MIN_PCT;
  }

  // ---- persistent smoothed expenditure ----
  // prior: { kcal, n } where kcal is the current smoothed TDEE (seed it from the Mifflin formula at
  // n=0) and n counts absorbed check-ins. estimate: this cycle's raw TDEE estimate. conf: 0..1 data
  // quality. The gain ramps with n so early cycles lean on the formula prior and, after ~3-4 cycles,
  // the observed data dominates; low-confidence cycles always move the estimate less.
  // `quality` (optional) is how well this cycle was TRACKED (logging and weigh-in coverage), kept apart
  // from `conf` because conf also carries deliberate discounts that say nothing about tracking: the
  // first-cycle water discount and the overlap discount on a widened read. Recording those as quality
  // would make the next ordinary cycle look like a leap in tracking and hand it the maximum weight.
  // Omitted, it defaults to conf; null leaves the stored quality untouched.
  // `ref` (optional) { perKg, nowKg, estKg } puts both numbers at today's weight before blending them.
  // A burn falls as weight comes off (BMR, steps and training all scale with kg), and both the stored
  // burn (learned at an older, heavier weight) and this cycle's read (centred on the middle of a
  // fortnight) describe a heavier body than the one the next target is for. Blending them as they
  // stand plans every week on a burn one to three weeks stale, which in simulation left a perfectly
  // compliant dieter losing ~0.49 kg a week against a 0.6 goal. The result carries `kg`, the weight
  // it is now true at, so the next check-in can carry it on again.
  var SETTLED_N = 4;          // cycles learned before the burn counts as settled
  var SETTLED_GAIN = 0.35;    // how far one settled week moves the burn toward its own read
  var SURPRISE_KCAL = 250;    // a gap up to this is ordinary week-to-week noise, taken in full
  var SURPRISE_KEEP = 0.4;    // share of the gap beyond that a one-off surprise is allowed to carry
  function updateExpenditure(prior, estimate, conf, quality, ref) {
    var est = +estimate;
    if (!isFinite(est)) return prior || null;
    var c = clamp(conf == null ? 0.5 : +conf, 0, 1);
    var pk = (prior && isFinite(+prior.kcal)) ? +prior.kcal : null;
    var hasRef = ref && isFinite(+ref.perKg) && isFinite(+ref.nowKg);
    if (hasRef) {
      if (isFinite(+ref.estKg)) est += ref.perKg * (ref.nowKg - ref.estKg);
      if (pk != null && prior.kg != null && isFinite(+prior.kg)) pk += ref.perKg * (ref.nowKg - +prior.kg);
    }
    var kgOut = hasRef ? { kg: round(+ref.nowKg, 2) } : {};
    var n = (prior && isFinite(+prior.n)) ? Math.max(0, +prior.n) : 0;
    var qc = quality === undefined ? c : (quality === null ? null : clamp(+quality, 0, 1));
    if (pk == null) return Object.assign({ kcal: round(est), n: 1, k: 1, q: qc == null ? null : round(qc, 3) }, kgOut);
    // Early on the estimate is mostly formula, so fresh reads earn weight quickly (0.2 -> 0.6). Once
    // it is SETTLED (four or more cycles learned) a single week only moves it 35% of the way: a
    // week's weight change is mostly water, salt and glycogen, and a burn that swings with it hands
    // that noise straight to the targets. This is the MacroFactor-style long memory.
    var ramp = n >= SETTLED_N ? SETTLED_GAIN : clamp((n + 1) / 5, 0.2, 0.6);
    // Let recent, better data outweigh the old estimate. People get better at tracking, and a burn
    // built on their early, patchier cycles shouldn't keep 40%+ of the say once they log fully.
    //  - quality lift: `q` is the running confidence of the cycles that BUILT the estimate. A cycle
    //    read with more confidence than that earns the difference as extra weight.
    //  - stale lift: held weeks (off plan, too few logs, diet break) don't update the estimate, so
    //    after a run of them it describes how you were eating weeks ago. Past a week old, it yields
    //    a little more each week, up to +0.25 at five weeks.
    // Both are capped at 0.85 so a single cycle can never wholly overwrite what's been learned.
    // Priors without q (state saved before this existed) get no quality lift; q is seeded from here.
    var q = (prior && prior.q != null && isFinite(+prior.q)) ? clamp(+prior.q, 0, 1) : null;
    var age = (prior && prior.ageDays != null && isFinite(+prior.ageDays)) ? +prior.ageDays : 0;
    var qualityLift = (q == null || qc == null) ? 0 : Math.max(0, qc - q);
    var staleLift = clamp((age - 7) / 28, 0, 0.25);
    var k = c * Math.min(0.85, ramp + Math.max(qualityLift, staleLift));
    var qNew = qc == null ? q : (q == null ? qc : q + 0.5 * (qc - q));
    // Surprise damping. A settled burn that one week suddenly reads far from is far more likely
    // looking at a water swing (a whoosh after a high, a salty weekend draining) than at a body
    // whose burn jumped hundreds of calories in seven days. The first SURPRISE_KCAL of the gap is
    // taken as it is; beyond that only SURPRISE_KEEP of it counts. If the next week surprises the
    // same way, that is a real change, not water, and it goes through undamped. `surp` remembers the
    // direction of a damped surprise for exactly one cycle.
    var gap = est - pk, surp = 0;
    var lastSurp = (prior && (prior.surp === 1 || prior.surp === -1)) ? prior.surp : 0;
    if (n >= SETTLED_N && Math.abs(gap) > SURPRISE_KCAL) {
      var sgn = gap > 0 ? 1 : -1;
      if (lastSurp !== sgn) { gap = sgn * (SURPRISE_KCAL + (Math.abs(gap) - SURPRISE_KCAL) * SURPRISE_KEEP); surp = sgn; }
    }
    var out = { kcal: round(pk + k * gap), n: n + 1, k: round(k, 3), q: qNew == null ? null : round(qNew, 3) };
    if (surp) out.surp = surp;
    return Object.assign(out, kgOut);
  }

  // A check-in held as TOO PATCHY TO READ says the weeks since the estimate was learned are not
  // ones it describes. The estimate itself stays put, since nothing measured it wrong, but its
  // quality drops, so the next on-plan, fully tracked week reads as the leap in reliability it is and
  // sets most of the burn (see the quality lift above). Someone who tracks fully week after week keeps
  // the ordinary weighting: the scenario tests show that pushing every such week harder only overshoots,
  // because the weight trend lags the eating that moved it.
  //
  // An OFF-PLAN week is different and gets expenditureAfterOffPlan instead: you told the app it
  // doesn't represent what you set out to do, and its log is the least likely to be complete, so it
  // must not touch the burn in any way. Not its number, not its standing, not even its age.
  var HELD_QUALITY = 0.4;
  function expenditureAfterHold(ex) {
    if (!ex || !(ex.kcal > 0)) return ex || null;
    var q = (ex.q != null && isFinite(+ex.q)) ? +ex.q : 1;
    return Object.assign({}, ex, { q: Math.min(q, HELD_QUALITY) });
  }

  // Off-plan weeks don't age the estimate either. Without this, a run of them would make the next
  // week lean harder on fresh data (the stale lift), which is still the off-plan weeks steering the
  // burn. heldDays is subtracted from the estimate's age and goes when the next check-in replaces it.
  function expenditureAfterOffPlan(ex, days) {
    if (!ex || !(ex.kcal > 0)) return ex || null;
    var d = Math.max(0, Math.round(+days || 0));
    return Object.assign({}, ex, { heldDays: (+ex.heldDays || 0) + d });
  }

  // ---- plateau detection ----
  // A cut is plateaued when the most recent >= minCycles consecutive check-ins were adherent,
  // trended nearly flat (|weekly change| < rateThreshold kg/wk) AND stepped calories down, i.e.
  // repeated cuts are no longer producing movement. History entries need { adhered, weeklyChangeKg,
  // deltaKcal }; anything missing those fields (older persisted state) safely breaks the run.
  function detectPlateau(checkins, goalType, opts) {
    var minRun = (opts && opts.minCycles) || 2;
    var thresh = (opts && opts.rateThreshold) || 0.15;
    if (goalType !== 'cut' || !checkins || !checkins.length) return { plateau: false, cycles: 0 };
    var run = 0;
    for (var i = checkins.length - 1; i >= 0; i--) {
      var c = checkins[i] || {};
      // A week you said was off plan is disregarded: it neither proves nor breaks a plateau.
      if (c.adhered === false) continue;
      if (c.weeklyChangeKg == null || c.deltaKcal == null) break;
      if (Math.abs(+c.weeklyChangeKg) < thresh && +c.deltaKcal < 0) run++;
      else break;
    }
    return { plateau: run >= minRun, cycles: run };
  }

  // Menstrual-cycle phase for a date, from a logged last-period start and average cycle length.
  // Extracellular water rises through the luteal phase, PEAKS on the first day of flow, and clears
  // over the next ~3-5 days (White 2011, 765 cycles); the nadir is the mid-follicular phase. So the
  // scale reads high for non-fat reasons across the premenstrual week and the first ~3 days of the
  // period. lowWater flags the cleanest weigh-in window (mid-follicular). Returns null unless on.
  function menstrualPhase(cfg, dateISO) {
    if (!cfg || !cfg.enabled || !cfg.lastStart) return null;
    var len = clamp(Math.round(+cfg.cycleLen || 28), 21, 40);
    var elapsed = daysBetweenISO(cfg.lastStart, dateISO);
    if (!(elapsed >= 0)) return null;
    var day = ((elapsed % len) + len) % len;                  // 0-indexed day of the current cycle
    var waterHigh = (day >= len - 7) || (day <= 2);           // premenstrual week + day-1 peak and its clear-out
    var lowWater = day >= 5 && day <= 13;                      // mid-follicular nadir: the cleanest read
    var phase = day <= 4 ? 'menstrual' : day <= 12 ? 'follicular' : day <= 15 ? 'ovulatory' : 'luteal';
    return { cycleDay: day, cycleLen: len, phase: phase, waterHigh: waterHigh, lowWater: lowWater, daysToNext: len - day };
  }

  function estimateExpenditure(opts) {
    var avgKcal = mean(opts.dailyKcal);
    var weeklyChangeKg = ((opts.trendEndKg - opts.trendStartKg) / opts.days) * 7;
    var tdee = avgKcal - (weeklyChangeKg * KCAL_PER_KG) / 7;
    return { tdee: round(tdee), avgKcal: round(avgKcal), weeklyChangeKg: round(weeklyChangeKg, 3), days: opts.days };
  }

  /* How a check-in reports the protein line.
   *
   * It used to say "protein stays at N g" unconditionally, which was true while protein was a fixed
   * coefficient on lean mass and a check-in only ever moved calories. In adaptive mode it is not:
   * a new body-fat reading moves the target, and a check-in that moved your protein while telling
   * you it stayed put is the app lying about its own arithmetic.
   */
  function ucfirst(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function proteinClause(prevTargets, newTargets) {
    var was = prevTargets ? +prevTargets.protein_g : NaN, now = newTargets.protein_g;
    if (!(was > 0) || was === now) return 'protein stays at ' + now + ' g';
    return 'protein ' + (now > was ? 'goes up to ' : 'comes down to ') + now + ' g';
  }

  function weeklyAdjust(opts) {
    var profile = opts.profile;
    var currentKcal = opts.currentTargets.kcal;
    var bmr = mifflinBMR(profile);
    var goalDelta = goalDailyDelta(profile.goalType, profile.rateKgPerWeek);
    // Weight-only lane: the person keeps roughly on plan but doesn't log every bite, so we can't trust
    // intake for the energy-balance read. The caller instead assumes intake == current target and feeds
    // an implied burn from the weigh-in trend; we steer purely on the gap between actual and goal rate.
    var wOnly = opts.mode === 'weightOnly';

    var minDays = opts.minDays || 5;
    var periodDays = opts.periodDays || (opts.estimate && opts.estimate.days) || 7;
    if (!wOnly && opts.adherenceDays < minDays) {
      return { changed: false, reason: 'You logged ' + opts.adherenceDays + ' days out of ' + periodDays + ', which isn\'t quite enough for me to read properly, so I\'m holding your targets rather than guessing. Give me a fuller cycle and I\'ll dial them in.', estimate: opts.estimate };
    }
    // A week right after eating went UP reads the refilled glycogen and its water as a gain, which can
    // drag the read below BMR. That is the scale, not the log, so it must not be blamed on logging (and
    // must not count towards the two-strikes switch to weigh-ins only). Hold, and say what it is.
    var trUp = opts.estimate && opts.estimate.transition && opts.estimate.transition.toKcal > opts.estimate.transition.fromKcal;
    if (!wOnly && trUp && opts.estimate.tdee < bmr * 1.05) {
      return { changed: false, direction: 'unchanged', deltaKcal: 0, transitionHeld: true,
        reason: 'The scale has gone up since you started eating more. That is the carbohydrate your muscles store refilling, with about three grams of water held with every gram of it, plus a little more food in your gut, not fat: gaining real fat takes thousands of kcal over maintenance, and you have not eaten that. So I\'m holding your targets rather than reading it as fat, and I\'ll read your burn from a settled week.',
        estimate: opts.estimate };
    }
    if (!wOnly && opts.estimate.tdee < bmr * 1.05) {
      return { changed: false, underReportFlagged: true, reason: 'Going by your log you\'d be burning less than your body needs just to keep the lights on, which almost always means a few things went under-logged rather than anything being wrong with you. It happens to everyone. I\'ll go by your weigh-ins this cycle and hold your targets.', estimate: opts.estimate };
    }
    // Cap each check-in's move PROPORTIONAL to estimated burn (bigger person / bigger adaptation ->
    // bigger allowed step; ~10% of TDEE, 150-350 kcal), THEN scale that by how confident this cycle's
    // data is, coverage of logging and weigh-ins, and cycle length. A complete cycle earns
    // the full step; a sparser one moves more cautiously so noise can't drive a big swing. Follows
    // Helms/Nippard practical sizing and MacroFactor's expenditure-scaled, smoothed adjustments.
    var logCov = clamp((opts.adherenceDays || 0) / periodDays, 0, 1);
    // A single weekly weigh-in is full coverage for THAT cadence, just noisier than a daily average, so
    // treat it as present-but-moderate rather than reading as 1-of-7 days missing.
    var weighCov = opts.weighCadence === 'single'
      ? ((opts.weighDays || 0) >= 1 ? 0.7 : 0)
      : clamp((opts.weighDays != null ? opts.weighDays : (opts.adherenceDays || 0)) / periodDays, 0, 1);
    // Weight-only leans entirely on weigh-in coverage; the balance lane takes the weaker of the two.
    // An on-plan week (an off-plan one never gets here, it is held upstream) that is FULLY TRACKED:
    // food logged on at least 90% of the days that could be finished, and weighed on at least 75% of
    // mornings (the trend smooths over a missed one, so one gap in five days still reads fine). The
    // log window leaves out an unfinished check-in day: you check in in the morning, and counting that
    // day as unlogged was marking every fully logged week as 6 of 7. A fully tracked week is trusted in
    // full, and a short one (five or six days) is not marked down for its length.
    var logDen = (opts.logWindow != null && +opts.logWindow > 0) ? +opts.logWindow : periodDays;
    var fullyTracked = !wOnly && opts.weighCadence !== 'single' && periodDays >= 5
      && (opts.adherenceDays || 0) >= 4 && (opts.adherenceDays || 0) / logDen >= 0.9
      && (opts.weighDays || 0) >= 4 && (opts.weighDays || 0) / periodDays >= 0.75;
    var conf = fullyTracked ? 1 : clamp((wOnly ? weighCov : Math.min(logCov, weighCov)) * clamp(periodDays / 7, 0.6, 1), 0, 1);
    var trackQuality = conf; // before the overlap discount below: how well this cycle was tracked
    // A read window that reaches back PAST the last check-in is mostly evidence that has already
    // been acted on once. Re-reading it is right - a window has to be whole weeks or a weekly eating
    // rhythm tilts it - but treating it as a full cycle's worth of new proof is not: the same days
    // would move the targets twice. confScale is the share of the window that is genuinely new, so a
    // short transition cycle nudges the smoothed burn gently instead of earning a full-size step.
    if (opts.confScale != null && isFinite(+opts.confScale)) conf = clamp(conf * clamp(+opts.confScale, 0, 1), 0, 1);
    var confidence = conf >= 0.85 ? 'high' : conf >= 0.6 ? 'medium' : 'low';
    // Smoothed expenditure: when a prior { kcal, n } state is supplied, fold this cycle's raw
    // estimate into it (confidence-scaled) and build the desired target on the SMOOTHED burn,
    // not the noisy single-cycle read. Without a prior (legacy callers), use the raw estimate.
    var smoothed = null, burnRef = opts.estimate.tdee;
    // Burn at today's weight, when the read says what weight it was taken at (see updateExpenditure).
    var perKg = burnPerKg(profile);
    var ref = (isFinite(+opts.estimate.kgMid) && isFinite(+profile.weightKg)) ? { perKg: perKg, nowKg: +profile.weightKg, estKg: +opts.estimate.kgMid } : null;
    if (opts.expenditure && isFinite(+opts.expenditure.kcal)) {
      smoothed = updateExpenditure(opts.expenditure, opts.estimate.tdee, conf, trackQuality, ref);
      burnRef = smoothed.kcal;
    } else if (ref) burnRef = round(burnRef + perKg * (ref.nowKg - ref.estKg));
    // ...and the target is for the week AHEAD, whose middle is half a week further along the goal.
    var planBurn = ref ? burnRef + perKg * (goalDelta / KCAL_PER_KG) * 3.5 : burnRef;
    var desiredKcal = planBurn + goalDelta;
    // Deadband: a difference smaller than measurement noise is not worth chasing. Hold instead of
    // proposing a token change. Uses the estimate's uncertainty band when one is available.
    // The hold is decided on CALORIES (the target is already within noise of what the burn says), not
    // on the rate. Usually the two agree. When they don't, "spot on" would contradict the rate shown
    // right above it, so name what is actually holding the number: the burn.
    function deadbandReason(actualRate) {
      var expRate = profile.goalType === 'cut' ? -Math.abs(profile.rateKgPerWeek || 0) : profile.goalType === 'gain' ? Math.abs(profile.rateKgPerWeek || 0) : 0;
      var kg = function (v) { return profile.weight_unit === 'st_lb' ? (Math.abs(v) * 2.20462).toFixed(1) + ' lb' : Math.abs(v).toFixed(2) + ' kg'; };
      if (!isFinite(+actualRate) || Math.abs(actualRate - expRate) <= 0.1)
        return 'That\'s near enough spot on. Nudging your ' + currentKcal + ' either way would be chasing noise rather than fat, so I\'m leaving it exactly where it is.';
      var rateStr = actualRate < -0.02 ? 'losing ' + kg(actualRate) + '/wk' : actualRate > 0.02 ? 'gaining ' + kg(actualRate) + '/wk' : 'holding steady';
      var goalStr = profile.goalType === 'maintain' ? 'holding steady' : (profile.goalType === 'cut' ? 'losing ' : 'gaining ') + kg(expRate) + '/wk';
      return 'You\'re ' + rateStr + ' against a plan of ' + goalStr + ', but your burn reads about ' + round(burnRef) + ' a day, and from that your ' + currentKcal
        + ' is already within noise of what the plan needs, so I\'m holding. If the scale keeps telling a different story, your next check-in will move it.';
    }
    var noiseKcal = (opts.estimate.band != null && isFinite(+opts.estimate.band)) ? clamp(+opts.estimate.band, 50, 150) : 50;
    if (Math.abs(desiredKcal - currentKcal) < noiseKcal) {
      var actual0 = opts.estimate.weeklyChangeKg;
      return { changed: false, direction: 'unchanged', holdWithinNoise: true, deltaKcal: 0, confidence: confidence,
        expectedKgPerWeek: round(profile.goalType === 'cut' ? -Math.abs(profile.rateKgPerWeek || 0) : profile.goalType === 'gain' ? Math.abs(profile.rateKgPerWeek || 0) : 0, 2),
        actualKgPerWeek: round(actual0, 3), expenditure: smoothed, fullyTracked: fullyTracked,
        reason: deadbandReason(actual0), estimate: opts.estimate };
    }
    var fullCap = clamp(round(0.10 * (burnRef || currentKcal)), 150, 350);
    var adjCap = clamp(round(fullCap * (0.5 + 0.5 * conf)), 100, 350);
    var cappedDelta = clamp(desiredKcal - currentKcal, -adjCap, adjCap);
    var newKcal = Math.max(kcalFloor(profile), currentKcal + cappedDelta);
    var newTargets = macrosFromKcal(newKcal, profile);
    newTargets.estimatedTDEE = round(burnRef);
    newTargets.source = wOnly ? 'adaptive-weight' : 'adaptive';
    var dir = cappedDelta > 0.5 ? 'up' : (cappedDelta < -0.5 ? 'down' : 'unchanged');

    // Menstrual water hold: a premenstrual water rise can masquerade as a stall (or a gain), so never
    // CUT calories on it. Hold this cycle and let the first check-in after the period read the trend
    // cleanly. Increases (dir up) are still safe and go through as normal.
    if (opts.waterHigh && dir === 'down') {
      var expW = profile.goalType === 'cut' ? -Math.abs(profile.rateKgPerWeek || 0) : profile.goalType === 'gain' ? Math.abs(profile.rateKgPerWeek || 0) : 0;
      return { changed: false, direction: 'unchanged', deltaKcal: 0, confidence: confidence, waterHeld: true,
        expectedKgPerWeek: round(expW, 2), actualKgPerWeek: round(opts.estimate.weeklyChangeKg, 3), expenditure: smoothed, fullyTracked: fullyTracked,
        reason: 'This cycle overlaps the water-weight rise around your period (it peaks on day one of your period and can look like a stall). Rather than cut on what\'s most likely water, not fat, I\'m holding you at ' + currentKcal + ' kcal. A check-in in the week after your period reads cleanest.', estimate: opts.estimate };
    }

    // ---- transparent, blunt-but-friendly explanation of the change ----
    var unit = profile.weight_unit;
    function rt(kg) { return unit === 'st_lb' ? (Math.abs(kg) * 2.20462).toFixed(1) + ' lb' : Math.abs(kg).toFixed(2) + ' kg'; }
    var goal = profile.goalType;
    var actual = opts.estimate.weeklyChangeKg; // -ve = losing
    var expected = goal === 'cut' ? -Math.abs(profile.rateKgPerWeek || 0) : goal === 'gain' ? Math.abs(profile.rateKgPerWeek || 0) : 0;
    var actualStr = actual < -0.02 ? 'losing ' + rt(actual) + '/wk' : actual > 0.02 ? 'gaining ' + rt(actual) + '/wk' : 'holding steady';
    var deltaR = Math.abs(round(cappedDelta));
    var newKcalR = round(newKcal);
    var reason;
    if (dir === 'unchanged') {
      if (goal === 'maintain') reason = 'You\'re ' + actualStr + '. Steady, exactly the plan. Keeping you at ' + newKcalR + ' kcal. No change, nice work.';
      else reason = 'Your goal is to ' + (goal === 'cut' ? 'lose' : 'gain') + ' ' + rt(expected) + '/wk and you\'re ' + actualStr + '. Bang on target. No change: keep doing exactly what you\'re doing.';
    } else {
      // The sentence has to come from comparing the actual RATE with the goal rate, not from which way
      // the calories moved. The two usually agree, but not always: the new target is built on the
      // smoothed burn (burnRef + goalDelta), so a cycle that ran slower than target while eating above
      // it reads a HIGHER burn and can still move calories up. Saying "faster than your target" there
      // is the app contradicting its own numbers, so name the real driver (the burn) instead.
      var RATE_TOL = 0.05; // kg/wk: inside this the rate is "about on" target, not faster or slower
      // The week is judged against the pace it was RUN at. When a phase has just moved the pace,
      // `expected` is already next week's, and "slower than 0.81" about a week planned at 0.93 is
      // grading it against a target it never had.
      var ranRate = (opts.prevRateKgPerWeek != null && isFinite(+opts.prevRateKgPerWeek) && goal !== 'maintain') ? Math.abs(+opts.prevRateKgPerWeek) : null;
      var paceMoved = ranRate != null && Math.abs(ranRate - Math.abs(profile.rateKgPerWeek || 0)) >= 0.01;
      var judged = paceMoved ? (goal === 'cut' ? -ranRate : ranRate) : expected;
      var gap = actual - judged; // +ve = heavier than plan (slower cut / faster gain)
      var rateCmp = Math.abs(gap) <= RATE_TOL ? 'on' : goal === 'gain' ? (gap > 0 ? 'faster' : 'slower') : (gap > 0 ? 'slower' : 'faster');
      var cmpWord = rateCmp === 'on' ? 'about on' : rateCmp === 'faster' ? 'faster than' : 'slower than';
      var avgK = opts.estimate.avgKcal;
      var verb = dir === 'up' ? (goal === 'cut' ? 'giving you back ' : 'adding ') : (goal === 'gain' ? 'trimming ' : 'dropping you ');
      // Names what actually moved the number. Two things can: the pace (a phase steering towards its
      // date) and the burn (what this week taught). They can pull opposite ways, and saying "your burn
      // is higher" when the burn fell and the pace did the work is the app misreporting its own sums.
      function burnWhy() {
        var nowRate = Math.abs(profile.rateKgPerWeek || 0);
        var paceKcal = paceMoved ? goalDailyDelta(goal, nowRate) - goalDailyDelta(goal, ranRate) : 0; // +ve = more food
        // The burn the current target implies: target minus the pace it was set for. With it, the
        // change splits exactly into a burn part and a pace part, so neither is named by guesswork.
        var built = round(currentKcal - goalDailyDelta(goal, paceMoved ? ranRate : nowRate));
        var burnMove = round(burnRef) - built;
        var withDir = function (v) { return dir === 'up' ? v > 0 : v < 0; };
        // Each driver in two forms: as the reason ("your pace eases ...") and as what it outweighs
        // ("your burn reading lower ...").
        var paceFrom = ' from ' + rt(ranRate) + '/wk to ' + rt(nowRate) + '/wk';
        var paceT = paceMoved ? ['your pace ' + (nowRate < ranRate ? 'eases' : 'rises') + paceFrom, 'your pace ' + (nowRate < ranRate ? 'easing' : 'rising') + paceFrom] : null;
        var burnRest = (burnMove > 0 ? 'higher' : 'lower') + ' than the ' + built + ' your targets were built on';
        var burnT = (Math.abs(burnMove) >= 15) ? ['your burn reads ' + burnRest, 'your burn reading ' + burnRest] : null;
        var drivers = [], against = [];
        if (paceT) { if (withDir(paceKcal)) drivers.push(paceT[0]); else against.push(paceT[1]); }
        if (burnT) { if (withDir(burnMove)) drivers.push(burnT[0]); else against.push(burnT[1]); }
        var eatClause = '';
        if (!wOnly && !(opts.estimate && opts.estimate.matched) && isFinite(+avgK) && !paceMoved) {
          if (dir === 'up' && avgK > currentKcal + 25) eatClause = ' while averaging ' + round(avgK) + ' kcal a day, above your ' + currentKcal + ' target';
          if (dir === 'down' && avgK < currentKcal - 25) eatClause = ' while averaging ' + round(avgK) + ' kcal a day, under your ' + currentKcal + ' target';
        }
        var lead = goal === 'maintain' ? 'That\'s ' + (Math.abs(actual) <= 0.02 ? 'about steady' : 'a little off steady')
          : 'That\'s ' + cmpWord + (paceMoved ? ' the ' + rt(judged) + '/wk this week was planned at' : ' your ' + rt(judged) + '/wk target') + eatClause;
        // "but" when the week's rate on its own argues the other way from where the number went.
        var rateAgainst = goal !== 'maintain' && rateCmp !== 'on' && ((rateCmp === 'slower') === (goal === 'cut' ? dir === 'up' : dir === 'down'));
        var cause = drivers.length ? (rateAgainst ? ', but ' : ', and ') + drivers.join(', and ') + (against.length ? ', which more than makes up for ' + against.join(' and ') : '') + '. '
          : '. ';
        var goalWord = goal === 'maintain' ? 'holding steady' : (goal === 'cut' ? 'losing ' : 'gaining ') + rt(nowRate) + '/wk';
        return lead + cause + ucfirst(goalWord) + ' from here means eating ' + (dir === 'up' ? 'a little more' : 'a little less') + ', so I\'m ' + verb;
      }
      var why;
      if (paceMoved) why = burnWhy();
      else if (goal === 'cut') {
        if (dir === 'down' && rateCmp === 'slower') why = 'That\'s slower than the ' + rt(expected) + '/wk you\'re aiming for' + (actual > 0.02 ? ' (you actually went up)' : '') + ', so to get fat loss moving again I\'m dropping you ';
        else if (dir === 'up' && rateCmp === 'faster') why = 'That\'s faster than your ' + rt(expected) + '/wk target. Great going, but to protect muscle and keep it sustainable I\'m giving you back ';
        else why = burnWhy();
      } else if (goal === 'gain') {
        if (dir === 'up' && rateCmp === 'slower') why = 'That\'s slower than the ' + rt(expected) + '/wk you\'re aiming for' + (actual <= 0 ? ' (you didn\'t gain)' : '') + ', so to keep the muscle coming I\'m adding ';
        else if (dir === 'down' && rateCmp === 'faster') why = 'That\'s faster than your ' + rt(expected) + '/wk target, and extra gain that quick is mostly fat, so I\'m trimming ';
        else why = burnWhy();
      } else {
        if (dir === 'up' && actual < -0.02) why = 'You\'re meant to hold steady but you\'re drifting down, so to stop the slide I\'m adding ';
        else if (dir === 'down' && actual > 0.02) why = 'You\'re meant to hold steady but you\'re drifting up, so to bring it back I\'m trimming ';
        else why = burnWhy();
      }
      reason = 'You\'re ' + actualStr + '. ' + why + deltaR + ' kcal, so ' + newKcalR + ' a day from here. ' + (wOnly ? 'Your weigh-ins put' : 'Your food and your weight together put') + ' your burn at around ' + round(burnRef) + ' a day, and ' + proteinClause(opts.currentTargets, newTargets) + '.';
    }
    return { changed: dir !== 'unchanged', direction: dir, deltaKcal: round(cappedDelta), adjCap: round(adjCap), confidence: confidence, expectedKgPerWeek: round(expected, 2), actualKgPerWeek: round(actual, 3), newTargets: newTargets, reason: reason, estimate: opts.estimate, expenditure: smoothed, fullyTracked: fullyTracked };
  }

  // First-cycle (no prior baseline) adjustment. Early rapid weight change is largely water and glycogen,
  // not fat, and a short window is noisy, so instead of a full retune we give a SMALL, science-scaled
  // nudge in the "eat more" direction when a cut runs faster than target (or trim a too-fast gain). The
  // nudge scales with how far past target you are, is discounted for water plus the short window
  // (keep only 25-60%, rising toward a fortnight), and is hard-capped. Normal cycle-vs-cycle adjustment
  // (weeklyAdjust) takes over from the second check-in once a real baseline exists.
  function earlyAdjust(opts) {
    var profile = opts.profile;
    var currentKcal = opts.currentTargets.kcal;
    var minDays = opts.minDays || 5;
    var periodDays = opts.periodDays || (opts.estimate && opts.estimate.days) || 7;
    var unit = profile.weight_unit;
    var goal = profile.goalType;
    var actual = opts.estimate.weeklyChangeKg; // -ve = losing
    var target = goal === 'cut' ? -Math.abs(profile.rateKgPerWeek || 0) : goal === 'gain' ? Math.abs(profile.rateKgPerWeek || 0) : 0;
    function rt(kg) { return unit === 'st_lb' ? (Math.abs(kg) * 2.20462).toFixed(1) + ' lb' : Math.abs(kg).toFixed(2) + ' kg'; }
    var actualStr = actual < -0.02 ? 'losing ' + rt(actual) + '/wk' : actual > 0.02 ? 'gaining ' + rt(actual) + '/wk' : 'holding steady';
    if (opts.adherenceDays < minDays) {
      return { changed: false, earlyPhase: true, reason: 'You logged ' + opts.adherenceDays + ' days out of ' + periodDays + ', which isn\'t quite enough to read properly, so I\'m holding your targets. Give me a fuller cycle and I\'ll dial them in.', estimate: opts.estimate };
    }
    // Only act on a CLEAR deviation past target (>0.25 kg/wk), and only in the "eat more" direction this
    // early, so noisy first-week data can never over-cut you.
    var pastTarget = 0, dir = 'unchanged';
    if (goal === 'cut' && actual < target - 0.25) { pastTarget = Math.abs(actual) - Math.abs(target); dir = 'up'; }
    else if (goal === 'gain' && actual > target + 0.25) { pastTarget = actual - target; dir = 'down'; }
    var earlyCap = opts.earlyCap || 150;
    var fullGiveBack = pastTarget * KCAL_PER_KG / 7;                 // kcal/day if the excess were all fat
    var earlyFactor = clamp(periodDays / 14, 0.25, 0.6);            // discount water + short-window noise
    var nudge = clamp(round(fullGiveBack * earlyFactor / 10) * 10, 0, earlyCap);
    if (opts.waterHigh && dir === 'down') {
      return { changed: false, earlyPhase: true, direction: 'unchanged', waterHeld: true, expectedKgPerWeek: round(target, 2), actualKgPerWeek: round(actual, 3),
        reason: 'You\'re ' + actualStr + ', but this cycle overlaps the water-weight rise around your period, so I\'m holding rather than trimming on what\'s likely water, not fat. A check-in in the week after your period reads cleanest.', estimate: opts.estimate };
    }
    if (dir === 'unchanged' || nudge < 25) {
      return { changed: false, earlyPhase: true, direction: 'unchanged', expectedKgPerWeek: round(target, 2), actualKgPerWeek: round(actual, 3),
        reason: 'You\'re ' + actualStr + '. This early it\'s a short, noisy read and a lot of any first-fortnight change is water, not fat, so I\'m holding for now. Keep logging and weighing daily and I\'ll retune from your settled trend.', estimate: opts.estimate };
    }
    var signed = dir === 'up' ? nudge : -nudge;
    var newKcal = Math.max(kcalFloor(profile), currentKcal + signed);
    var newTargets = macrosFromKcal(newKcal, profile);
    newTargets.estimatedTDEE = opts.estimate.tdee;
    newTargets.source = 'adaptive-early';
    var reason = goal === 'gain'
      ? 'You\'re ' + actualStr + ', quicker than your ' + rt(target) + '/wk target. Some early gain is water and food weight, not muscle, so rather than a big cut I\'ve trimmed ' + nudge + ' kcal to ' + round(newKcal) + '. Keep going and I\'ll fine-tune from your settled trend next check-in. ' + ucfirst(proteinClause(opts.currentTargets, newTargets)) + '.'
      : 'You\'re ' + actualStr + ', quicker than your ' + rt(target) + '/wk target. A lot of an early drop is water and glycogen, not fat, so rather than a big jump I\'ve nudged you up ' + nudge + ' kcal to ' + round(newKcal) + '. Keep it up and I\'ll fine-tune from your settled trend next check-in. ' + ucfirst(proteinClause(opts.currentTargets, newTargets)) + '.';
    return { changed: true, earlyPhase: true, direction: dir, deltaKcal: signed, confidence: 'low', expectedKgPerWeek: round(target, 2), actualKgPerWeek: round(actual, 3), newTargets: newTargets, reason: reason, estimate: opts.estimate };
  }

  // ---- linear regression: returns slope, intercept, and standard error of slope ----
  function linreg(xs, ys) {
    var n = xs.length;
    if (n < 2) return { slope: 0, intercept: ys.length ? ys[0] : 0, slopeSE: Infinity, n: n };
    var xbar = mean(xs), ybar = mean(ys);
    var sxx = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sxx += (xs[i] - xbar) * (xs[i] - xbar); sxy += (xs[i] - xbar) * (ys[i] - ybar); }
    if (sxx === 0) return { slope: 0, intercept: ybar, slopeSE: Infinity, n: n };
    var slope = sxy / sxx, intercept = ybar - slope * xbar;
    var ssr = 0;
    for (var j = 0; j < n; j++) { var e = ys[j] - (intercept + slope * xs[j]); ssr += e * e; }
    var slopeSE = n > 2 ? Math.sqrt((ssr / (n - 2)) / sxx) : Infinity;
    return { slope: slope, intercept: intercept, slopeSE: slopeSE, n: n };
  }

  // ---- Theil-Sen robust slope: the median of all pairwise slopes. A single water-weight spike or
  // scale blip cannot drag it the way it drags an OLS fit. Intercept is the median residual offset.
  function theilSen(xs, ys) {
    var n = xs.length;
    if (n < 2) return { slope: 0, intercept: ys.length ? ys[0] : 0, n: n };
    function median(a) { var s = a.slice().sort(function (p, q) { return p - q; }); var m = s.length; return m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2; }
    var slopes = [];
    for (var i = 0; i < n; i++) {
      for (var j = i + 1; j < n; j++) {
        var dx = xs[j] - xs[i];
        if (dx !== 0) slopes.push((ys[j] - ys[i]) / dx);
      }
    }
    if (!slopes.length) return { slope: 0, intercept: mean(ys), n: n };
    var slope = median(slopes);
    var intercept = median(xs.map(function (x, k) { return ys[k] - slope * x; }));
    return { slope: slope, intercept: intercept, n: n };
  }

  // ---- live (between-check-in) expenditure estimate with an uncertainty band ----
  // opts: { weights:[{date,kg}], kcalByDate:{date:kcal}, today, windowDays,
  //         currentTargetKcal, goalType, rateKgPerWeek }
  // Returns a point TDEE, a ± band (combining weight-trend and intake uncertainty),
  // a confidence label, the observed trend, and a forecast of the next check-in nudge.
  function liveExpenditure(opts) {
    var windowDays = opts.windowDays || 14;
    var today = opts.today;
    var startISO = shiftISOdays(today, -(windowDays - 1));
    function dayIndex(iso) { return daysBetweenISO(startISO, iso); }

    // weigh-ins within the window
    var ws = (opts.weights || []).filter(function (w) { return w.date >= startISO && w.date <= today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    // logged intake days within the window; incomplete days (well under that day's target,
    // i.e. logging was abandoned partway) are excluded when targets are supplied.
    var kbd = opts.kcalByDate || {};
    var tbd = opts.targetByDate || null;
    var loggedVals = [];
    for (var d in kbd) {
      if (d >= startISO && d <= today && kbd[d] > 0 && (!tbd || isCompleteDay(kbd[d], tbd[d]))) loggedVals.push(kbd[d]);
    }

    var weighDays = ws.length, loggedDays = loggedVals.length;
    var spanDays = weighDays ? (dayIndex(ws[weighDays - 1].date) - dayIndex(ws[0].date) + 1) : 0;
    // Need a real spread of weigh-ins and enough logged days to say anything.
    if (weighDays < 4 || loggedDays < 5 || spanDays < 7) {
      // The SPREAD travels with the two counts. It is a condition of the read in its own right - four
      // weigh-ins crammed into three days is a snapshot, not a trend - and leaving it out of what a
      // refusal reports meant the card could say "enough" of everything it knew about and still have
      // nothing to show, with nothing on screen naming the thing actually being waited for.
      return { ok: false, weighDays: weighDays, loggedDays: loggedDays, spanDays: spanDays,
        needWeigh: 4, needLog: 5, needSpan: 7, windowDays: windowDays };
    }

    var xs = ws.map(function (w) { return dayIndex(w.date); });
    var ys = ws.map(function (w) { return w.kg; });
    var reg = linreg(xs, ys); // kept for the slope standard error (uncertainty band)
    var slopeKgPerDay = theilSen(xs, ys).slope; // robust point slope, outlier-resistant
    var avgKcal = mean(loggedVals);
    var tdee = avgKcal - slopeKgPerDay * KCAL_PER_KG;

    // Uncertainty: (a) weight-trend slope SE -> kcal/day, (b) intake sampling SE,
    // inflated when days are unlogged (mean intake is then less representative).
    var weightSEkcal = (isFinite(reg.slopeSE) ? reg.slopeSE : 0) * KCAL_PER_KG;
    var intakeSD = 0;
    if (loggedDays > 1) { var m = avgKcal, s = 0; for (var k = 0; k < loggedVals.length; k++) s += (loggedVals[k] - m) * (loggedVals[k] - m); intakeSD = Math.sqrt(s / (loggedDays - 1)); }
    var intakeSE = intakeSD / Math.sqrt(loggedDays);
    var coverage = clamp(loggedDays / windowDays, 0, 1);
    var intakePenalty = 1 + (1 - coverage) * 1.5; // up to +150% when few days logged
    var sigma = Math.sqrt(weightSEkcal * weightSEkcal + (intakeSE * intakePenalty) * (intakeSE * intakePenalty));
    if (!isFinite(sigma)) sigma = 250;
    sigma = Math.max(sigma, 40); // never claim silly precision
    var band = round(sigma / 10) * 10;

    var weeklyChangeKg = slopeKgPerDay * 7;
    var direction = weeklyChangeKg < -0.03 ? 'down' : weeklyChangeKg > 0.03 ? 'up' : 'flat';

    // Plausibility guard: a fast water-weight swing over a short window can imply an
    // absurd (or negative) TDEE. If the estimate is outside a sane band around BMR,
    // flag it as still-settling rather than showing a garbage number.
    var bmr = opts.bmr || 0;
    var plausible = !bmr || (tdee >= bmr * 0.9 && tdee <= bmr * 2.6);
    if (!plausible) {
      return {
        ok: true, implausible: true, tdee: round(tdee), weeklyChangeKg: round(weeklyChangeKg, 2), direction: direction,
        weighDays: weighDays, loggedDays: loggedDays, windowDays: windowDays,
      };
    }

    // Confidence from band width relative to TDEE plus data quantity.
    var rel = band / Math.max(tdee, 1);
    var confidence = (rel < 0.055 && weighDays >= 7 && loggedDays >= 10) ? 'high'
      : (rel < 0.11 && weighDays >= 5 && loggedDays >= 7) ? 'medium' : 'low';

    // Forecast the next check-in nudge: compare implied target to current target.
    var goalDelta = goalDailyDelta(opts.goalType, opts.rateKgPerWeek);
    var desired = tdee + goalDelta;
    var rawDelta = desired - (opts.currentTargetKcal || tdee);
    // Same proportional cap the check-in applies, scaled by this estimate's confidence.
    var confFactor = confidence === 'high' ? 1 : confidence === 'medium' ? 0.75 : 0.5;
    var fcCap = clamp(round(0.10 * tdee * confFactor), 100, 350);
    var fcDelta = clamp(rawDelta, -fcCap, fcCap);
    var forecast;
    if (confidence === 'low') forecast = { dir: 'unknown', deltaKcal: 0, text: 'too early to say whether it will move your targets' };
    else if (Math.abs(fcDelta) < 25) forecast = { dir: 'hold', deltaKcal: 0, text: 'on track, no change likely' };
    else forecast = { dir: fcDelta > 0 ? 'up' : 'down', deltaKcal: round(fcDelta), text: (fcDelta > 0 ? 'leaning towards a small increase' : 'leaning towards a small decrease') + ' (~' + Math.abs(round(fcDelta)) + ' kcal)' };

    return {
      ok: true, tdee: round(tdee), band: band, low: round(tdee - band), high: round(tdee + band),
      confidence: confidence, weeklyChangeKg: round(weeklyChangeKg, 2), direction: direction,
      avgKcal: round(avgKcal), weighDays: weighDays, loggedDays: loggedDays, windowDays: windowDays,
      forecast: forecast,
    };
  }

  // ---- daily target composition (extracted from the UI, pure) ----
  // opts: {
  //   base: {kcal, protein_g, fat_g, carbs_g},          current base targets
  //   date: 'YYYY-MM-DD',                                the day being composed
  //   floorKcal: number,                                 kcal floor (use kcalFloor(profile))
  //   cycling: {enabled, highDays, deltaPct} | null,     the plan as it stands NOW
  //   cyclingHistory: [{effective_date, enabled, highDays, deltaPct}] | null   dated plan changes;
  //                                                      each day is composed against the plan in
  //                                                      force on it, so an edit today can't
  //                                                      restate a day already eaten
  //   carryover: {enabled, mode, capKcal} | null,        capKcal default 400 (store default)
  //   cycleStart: 'YYYY-MM-DD',                          first day of the CURRENT cycle, i.e. the
  //                                                      day AFTER the last check-in (exclusive)
  //   cycleDays: number | undefined                      how many days the cycle runs, from
  //                                                      cycleStart to the day before the next
  //                                                      check-in is due; 7 when omitted
  //   eatenByDate: {iso: kcal},                          logged intake for past days of the cycle
  //   dayClosed: (iso) => boolean | undefined            days the person marked done eating; they
  //                                                      count as complete whatever their total
  //   targets: [{effective_date, kcal, ...}] | null      the dated target ledger; earlier days in
  //                                                      the cycle are scored against the base in
  //                                                      force on them, so a target set today can't
  //                                                      restate a day already eaten either. Absent,
  //                                                      every day reads `base`, as it always did.
  //   overrideShiftKcal: number                          per-day carb->fat rebalance (0 = none)
  //   cyclingChangedAt: 'YYYY-MM-DD' | null              legacy fallback for state with no history:
  //                                                      day the plan was last edited; days eaten
  //                                                      before it are locked out of carryover
  //   windowDeltaOn: (iso) => kcal | null                a declared window's shift for an EARLIER
  //                                                      day of the cycle, so the carryover ledger
  //                                                      scores a trip day against the target it
  //                                                      actually ran under. `base` already carries
  //                                                      it for `date` itself. A NUMBER (0 included)
  //                                                      means a window shapes that day, and the
  //                                                      weekday rhythm does not; null means no
  //                                                      window does and the rhythm stands.
  // }
  // Returns { base, cyc, carry, eff, carryDetail, floorLimited }.
  function composeDayTarget(opts) {
    var base = opts.base;
    if (!base) return null;
    var floor = opts.floorKcal != null ? opts.floorKcal : KCAL_FLOOR;
    var date = opts.date;
    // Every day is composed against the plan that was in force ON THAT DAY (see cyclingDeltaOn), so
    // changing the high/low plan today can never restate a day already eaten.
    var cycHist = opts.cyclingHistory || null;
    // ...and against the base target in force on it, for the same reason (see targetOn). The shape
    // is a percentage of the base, so an earlier day needs its own base for its own bump to read
    // right, not just for the flat part.
    function baseKcalOn(iso) {
      if (!opts.targets || !opts.targets.length) return base.kcal;
      var t = targetOn(opts.targets, iso);
      return (t && t.kcal) || base.kcal;
    }
    // ...and against the declared window in force on it, for the third time for the same reason. A
    // day inside a trip was set base + the window's bend, ate to it, and was then scored by the
    // carryover ledger against the bare stored target, because the bend is applied by the caller
    // before it gets here and the ledger only ever reconstructed cycling. Eating exactly to a 2,655
    // travel target booked an 1,155 kcal "surplus", which dispersed carryover then clawed straight
    // back off the rest of the trip: the plan quietly took itself apart the moment it was followed.
    // ONE shape per day, in the ledger exactly as on the day itself. A day inside a window (or one
    // of the days settling it up) is composed with the weekday rhythm switched OFF - the window is
    // the shape - so reconstructing that day as rhythm PLUS window invents a target it never ran
    // under. A cut with a high Saturday, and a Saturday spent abroad, was scored against a bar
    // carrying both bumps, and the phantom deficit that made was handed back over the days after
    // the trip. Which is why this asks whether a window shapes the day at all rather than adding
    // its number: `null` (or no function) means nothing does and the rhythm stands, and a NUMBER
    // means a window does - zero included, because a window that bends nothing still displaces the
    // rhythm.
    var windowDeltaOn = opts.windowDeltaOn || null;
    function planDelta(iso) {
      var w = windowDeltaOn ? windowDeltaOn(iso) : null;
      if (w != null) return +w || 0;
      return cyclingDeltaOn(opts.cycling, cycHist, iso, baseKcalOn(iso), floor);
    }
    // The day being composed already carries its window bend inside `base` (the caller applies it,
    // so the floor and the macro split see it), so only the LEDGER's past days need it added back.
    var cyc = cyclingDeltaOn(opts.cycling, cycHist, date, baseKcalOn(date), floor);
    var carry = 0, carryDetail = null;
    var co = opts.carryover;
    if (co && co.enabled && opts.cycleStart) {
      var cap = co.capKcal == null ? 400 : co.capKcal; // nullish: an explicit 0 means "no carryover room"
      var idx = Math.max(0, daysBetweenISO(opts.cycleStart, date)); // days elapsed in the cycle
      // How long this cycle actually runs: from the check-in it started on to the day before the
      // next one is due. Check-ins land on a chosen weekday, so a cycle can be five days or eleven,
      // and a fixed seven spread a short week's balance onto the day after the next check-in and cut
      // a long week's off two days early. Seven when the caller does not know.
      var cycleLen = (opts.cycleDays > 0) ? Math.round(opts.cycleDays) : 7;
      if (idx >= cycleLen) {
        // Past the end of the cycle (check-in due or overdue) the balance EXPIRES rather than
        // dribbling yesterday's maths into stale days indefinitely.
        carryDetail = { days: [], balance: 0, mode: co.mode, cap: cap, remaining: 0, applied: 0, cycleStart: opts.cycleStart, expired: true };
      } else {
        var eatenByDate = opts.eatenByDate || {};
        // A mid-cycle change to the high/low plan must not re-score the days already eaten under the
        // old plan (that would invent a phantom surplus/deficit). With a plan history each day is
        // scored against its own targets, so nothing needs locking out. Only state saved before the
        // history existed still needs the blunt version: we know the plan changed but not what it
        // was, so those days sit out of the carryover entirely.
        var accrueFrom = (cycHist && cycHist.length) ? null : (opts.cyclingChangedAt || null);
        var acc = 0, days = [];
        for (var i = 0; i < idx; i++) {
          var dISO = shiftISOdays(opts.cycleStart, i);
          if (accrueFrom && dISO < accrueFrom) continue;
          var e = eatenByDate[dISO];
          if (!(e > 0)) continue;
          var tgt = baseKcalOn(dISO) + planDelta(dISO);
          // A half-logged day would fake a huge deficit, so it sits out - unless the person closed it
          // ("Done for today"), which says the log IS the day, however light it is.
          if (!isCompleteDay(e, tgt) && !(opts.dayClosed && opts.dayClosed(dISO))) continue;
          var eaten = Math.round(e);
          acc += tgt - eaten;
          days.push({ date: dISO, eaten: eaten, delta: Math.round(tgt - eaten) });
        }
        // Dispersed spreads the balance across the days left in the week; Aggressive dumps it all today.
        var remaining = co.mode === 'dispersed' ? Math.max(1, cycleLen - idx) : 1;
        carry = carryoverDispersed(acc, remaining, cap);
        carryDetail = { days: days, balance: Math.round(acc), mode: co.mode, cap: cap, remaining: remaining, applied: carry, cycleStart: opts.cycleStart };
      }
    }
    // Never let cycling/carryover push a day below the calorie floor.
    var floorLimited = (cyc + carry) < (floor - base.kcal);
    var delta = Math.max(cyc + carry, floor - base.kcal);
    var eff = applyKcalDelta(base, delta);
    // What kind of day the plan made this (high / low / normal), for anything that names it.
    var cycPlan = opts.cycling ? cyclingOn(opts.cycling, cycHist, date) : null;
    var cycKind = cycPlan ? cyclingKind(cycPlan, weekdayOfISO(date)) : null;
    var cycLevel = cycPlan ? cyclingLevel(cycPlan, weekdayOfISO(date)) : null;
    // A low day can take part of its cut from fat instead of all of it from carbs. Holding fat flat
    // and flexing carbs alone is right for a high day (the extra goes where training wants it), but
    // on a deep low day it leaves 30 g of carbs under 180 g of protein. Only the low day's own cut
    // is shared, never carryover, and fat never goes below 0.6 g/kg-ish territory: it stops at half
    // of what the base gave it.
    var fatShare = cycPlan && cycKind === 'low' ? clamp(+cycPlan.lowFatShare || 0, 0, 1) : 0;
    if (fatShare > 0 && cyc < 0 && delta < 0) {
      var cut = Math.min(-cyc, -delta) * fatShare;
      var fat2 = Math.max(round(base.fat_g / 2), Math.round(eff.fat_g - cut / 9));
      var carbs2 = Math.max(0, Math.round((eff.kcal - eff.protein_g * 4 - fat2 * 9 - fiberReserveKcal(eff.kcal)) / 4));
      eff = Object.assign({}, eff, { fat_g: fat2, carbs_g: carbs2 });
    }
    // The day shift is a carb <-> fat rebalance at CONSTANT calories. Rounding each side from its own
    // unrounded figure broke that: carbs 71 -> 74 buys 12 kcal while fat 73 -> 72 gives back only 9,
    // so a shift meant to be energy-neutral moved the target's implied energy by up to ~6 kcal, and
    // the calorie ring and the macro meters stopped agreeing again for a reason that had nothing to do
    // with fibre. Fat takes the shift and carbs are derived from what is left, exactly as everywhere
    // else, so the rebalance is neutral by construction and only carb rounding (<=2 kcal) survives.
    var shift = opts.overrideShiftKcal || 0;
    if (shift) {
      var shiftedFat = Math.max(0, Math.round(eff.fat_g + shift / 9));
      var shiftedCarbs = Math.max(0, Math.round((eff.kcal - eff.protein_g * 4 - shiftedFat * 9 - fiberReserveKcal(eff.kcal)) / 4));
      eff = Object.assign({}, eff, { carbs_g: shiftedCarbs, fat_g: shiftedFat });
    }
    return { base: base, cyc: cyc, cycKind: cycKind, cycLevel: cycLevel, carry: carry, eff: eff, carryDetail: carryDetail, floorLimited: floorLimited };
  }

  // ---- can this cycle actually be read? -------------------------------------------------------
  // A short cycle cannot see a small change when the scale swings more than the change does. Someone
  // whose weight bounces 1.4 kg between mornings needs more days than someone who reads +-0.2 kg, and
  // the difference is not a matter of opinion: it is the standard error of the difference between two
  // cycle means, sd * sqrt(2/n). Reporting "flat" from a window too short to see the target is worse
  // than saying nothing, because it looks like a verdict on the person rather than on the data.
  //   opts: { weights:[{date,kg}], cycleStart, today, cycleDays, targetRatePerWeek, weighCadence }
  // Returns { readable, sd, noiseKg, signalKg, n, daysNeeded, readyOn } (readable:true when there is
  // nothing to warn about, including when there is too little data to judge noise at all).
  function readReliability(opts) {
    var cs = opts.cycleStart, today = opts.today;
    var cycleDays = opts.cycleDays || Math.max(1, daysBetweenISO(cs, today) + 1);
    var rate = Math.abs(opts.targetRatePerWeek || 0);
    // A single weekly reading has no within-cycle spread to measure, and maintenance has no target
    // movement to detect, so neither has a noise floor this can speak to.
    if (opts.weighCadence === 'single' || !(rate > 0)) return { readable: true, sd: null, n: 0 };
    var ws = (opts.weights || []).filter(function (w) { return w && w.kg != null; })
      .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    // Day-to-day noise, measured the robust way: the typical size of an overnight change, which for a
    // steady-ish series is about 1.4 sd. Uses up to the last 28 readings so it reflects this person now.
    var recent = ws.slice(-28), diffs = [];
    for (var i = 1; i < recent.length; i++) {
      var gap = daysBetweenISO(recent[i - 1].date, recent[i].date);
      if (gap === 1) diffs.push(Math.abs(recent[i].kg - recent[i - 1].kg));
    }
    if (diffs.length < 4) return { readable: true, sd: null, n: diffs.length };
    diffs.sort(function (a, b) { return a - b; });
    var med = diffs.length % 2 ? diffs[(diffs.length - 1) / 2] : (diffs[diffs.length / 2 - 1] + diffs[diffs.length / 2]) / 2;
    var sd = med / 1.128;   // median absolute successive difference -> sd, for a stable series
    var n = 0;
    for (var j = 0; j < ws.length; j++) if (ws[j].date >= cs && ws[j].date <= today) n++;
    if (n < 2) return { readable: true, sd: round(sd, 3), n: n };
    // Consecutive mornings are not independent: a salty meal or a big day inflates two or three
    // readings together, so five weigh-ins can carry less information than five coin flips. Discount
    // the count by the lag-1 autocorrelation of the readings around their own trend, the standard
    // effective-sample-size correction, so clustered water weight cannot masquerade as evidence.
    var nEff = Math.max(1.5, n * (1 - lag1Autocorr(recent)) / (1 + lag1Autocorr(recent)));
    // What we could detect from that many independent readings a side, versus what the goal should
    // have moved by now.
    var noise = sd * Math.sqrt(2 / nEff);
    var signal = rate * (cycleDays / 7);
    if (signal >= noise) return { readable: true, sd: round(sd, 3), noiseKg: round(noise, 2), signalKg: round(signal, 2), n: n };
    // How many more days of daily weighing until the target movement clears the noise. Both sides grow
    // with the window, so solve for the day count where signal >= sd * sqrt(2/days).
    var days = cycleDays;
    var perDayEff = nEff / n;   // hold this person's information-per-weigh-in as the window grows
    while (days < 28 && rate * (days / 7) < sd * Math.sqrt(2 / Math.max(1.5, days * perDayEff))) days++;
    return {
      readable: false, sd: round(sd, 3), noiseKg: round(noise, 2), signalKg: round(signal, 2), n: n,
      daysNeeded: days, readyOn: shiftISOdays(cs, days - 1),
    };
  }

  // Lag-1 autocorrelation of weigh-ins around their own trend line. 0 means each morning is fresh
  // information; higher means readings move in runs, as they do when water is coming and going.
  function lag1Autocorr(ws) {
    if (!ws || ws.length < 4) return 0;
    var ts = trendSeries(ws.map(function (w) { return { date: w.date, weightKg: w.kg }; }));
    var res = ws.map(function (w, i) { return w.kg - ts[i].trendKg; });
    var m = mean(res), num = 0, den = 0;
    for (var i = 1; i < res.length; i++) num += (res[i] - m) * (res[i - 1] - m);
    for (var j = 0; j < res.length; j++) den += (res[j] - m) * (res[j] - m);
    if (!(den > 0)) return 0;
    return clamp(num / den, 0, 0.9);
  }

  // ---- body-fat trend ------------------------------------------------------------------------
  // Body fat comes from three very different rulers: a smart scale (a reading every morning, noisy
  // by +-2 points on hydration alone), a photo estimate (episodic, directional), and a deliberate
  // measurement like DEXA or calipers (rare, the most trustworthy single number). All three are
  // worth having, so the app takes any of them and reads the TREND rather than the last number.
  //
  // Two rules make that honest:
  //   1. Gap-aware EMA at a slower alpha than weight. Daily scale noise is damped, but a reading
  //      after a six-week gap effectively becomes the trend, which is what you want from an
  //      episodic measurement.
  //   2. A change of METHOD restarts the trend instead of blending across it. A DEXA 18% after a
  //      scale's 24% is not a six-point drop in a day, it is a different ruler, and smoothing the
  //      two together would invent a fat loss that never happened (and move the protein target
  //      with it).
  var BF_TREND_ALPHA = 0.15;
  function bfSourceOf(r) { return (r && r.source) || 'manual'; }
  // readings: [{ date, pct, source }] in any order. Returns them sorted, each with trendPct.
  function bodyFatTrend(readings, alpha) {
    alpha = alpha == null ? BF_TREND_ALPHA : alpha;
    var rs = (readings || []).filter(function (r) { return r && r.pct != null && isFinite(+r.pct); })
      .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var out = [], trend = null, prevDate = null, prevSource = null;
    for (var i = 0; i < rs.length; i++) {
      var pct = +rs[i].pct, src = bfSourceOf(rs[i]);
      if (trend == null || src !== prevSource) trend = pct;   // first reading, or a new ruler
      else {
        var gap = prevDate != null ? daysBetweenISO(prevDate, rs[i].date) : 1;
        if (!isFinite(gap) || gap < 1) gap = 1;
        var effAlpha = 1 - Math.pow(1 - alpha, gap);
        trend = trend + effAlpha * (pct - trend);
      }
      prevDate = rs[i].date; prevSource = src;
      out.push({ date: rs[i].date, pct: pct, source: src, trendPct: round(trend, 1) });
    }
    return out;
  }
  // The body fat the app should ACT on (protein target, lean mass), plus the context needed to say
  // where it came from and whether it is getting stale. null when nothing has ever been recorded.
  function bodyFatNow(readings) {
    var ts = bodyFatTrend(readings);
    if (!ts.length) return null;
    var last = ts[ts.length - 1];
    var sameRuler = 0;
    for (var i = ts.length - 1; i >= 0 && ts[i].source === last.source; i--) sameRuler++;
    return { pct: last.trendPct, raw: last.pct, date: last.date, source: last.source, n: ts.length, nSameSource: sameRuler };
  }
  // Is a body-fat reading due? Not on a calendar: when the number would actually be WRONG. Body fat
  // only earns its keep by sizing the protein target off lean mass, so what matters is how far the
  // body has moved since the last reading. A deliberate measurement also goes stale slower than a
  // scale reading nobody took on purpose.
  //   opts: { readings, weightKg, weightAtLastReadingKg, today, minDays }
  // Returns { due, reason:'moved'|'stale'|null, kgMoved, daysSince } (due:false when never recorded,
  // so a first reading is invited elsewhere rather than nagged for here).
  function bodyFatReadingDue(opts) {
    var now = bodyFatNow(opts && opts.readings);
    if (!now) return { due: false, reason: null, kgMoved: null, daysSince: null };
    var days = daysBetweenISO(now.date, opts.today);
    var moved = (opts.weightKg != null && opts.weightAtLastReadingKg != null)
      ? Math.abs(opts.weightKg - opts.weightAtLastReadingKg) : null;
    var minDays = opts.minDays == null ? 14 : opts.minDays;
    // 3% of bodyweight is roughly where a stale body-fat figure starts to misprice protein.
    var moveTrigger = opts.weightKg != null ? Math.max(2, opts.weightKg * 0.03) : 3;
    if (days >= minDays && moved != null && moved >= moveTrigger) return { due: true, reason: 'moved', kgMoved: round(moved, 1), daysSince: days };
    if (days >= 84) return { due: true, reason: 'stale', kgMoved: moved != null ? round(moved, 1) : null, daysSince: days };
    return { due: false, reason: null, kgMoved: moved != null ? round(moved, 1) : null, daysSince: days };
  }

  // ---- check-in decision pipeline (extracted from the UI, pure) ----
  // Complete-day filtering, gap-aware trend cycle means, early vs normal adjustment choice,
  // expenditure smoothing and plateau detection. Coverage/adherence gating against minDays happens
  // inside weeklyAdjust/earlyAdjust as before.
  // opts: {
  //   profile, currentTargets,
  //   weights: [{date, kg}],                 full weigh-in history (any order)
  //   kcalByDate: {iso: kcal},               logged intake per day of the cycle
  //   targetByDate: {iso: kcal},             planned kcal per logged day (completeness checks; optional)
  //   cycleStart, today, cycleDays,
  //   floorISO: 'YYYY-MM-DD' | null,         the day this run began (a fresh start). The decision
  //                                          reads no weigh-in before it; see cycleMeans.
  //   weighDays, minDays, periodDays, earlyCap,
  //   confScale: 0..1 | null,                share of the read window that is NEW since the last
  //                                          check-in (see weeklyAdjust). 1 / omitted for an
  //                                          ordinary cycle; below 1 when the window was widened
  //                                          back past the last check-in to keep it whole weeks.
  //   expenditure: {kcal, n} | null,         smoothed prior (seed kcal from the formula at n=0)
  //   checkins: [{adhered, weeklyChangeKg, deltaKcal}, ...]   prior history for plateau detection
  // }
  // Returns { status: 'needdata' } or { status: 'proposed', ...adjust result, completeDays,
  // expenditure, plateau }.
  // The two weights a check-in is decided between, and the real span between them. Split out of
  // checkInDecision so the UI can SHOW the same numbers the decision is made from, rather than a
  // second, similar-looking average of its own.
  //   opts: { weights:[{date,kg}], cycleStart, today, cycleDays, weighCadence, floorISO }
  // Returns { cur, prev, curNow, prevNow, curCycle:[{date,weightKg}], spanDays, count, curDate, prevDate, source }
  // where source is 'trend' (EMA cycle means) or 'reading' (single weekly weigh-in).
  // `cur`/`prev` are the two weights the RATE is measured between, and they are cycle MEANS on
  // purpose: mean-to-mean over a fixed span is the change between the two weeks' midpoints, which
  // one salty morning cannot swing. `curNow` answers the different question of where you are NOW -
  // the trend on the cycle's last weigh-in. Averaging a falling week returns roughly its midpoint,
  // so `cur` sits days behind the person; anything that means "your weight today" (the bodyweight
  // the plan is built from, what the check-in records) wants curNow, and only the rate wants cur.
  // prevNow is the same reading a cycle back, so "your trend moved X" can be stated endpoint to
  // endpoint without borrowing half of it from the mean-to-mean pair.
  // floorISO is the day the current run began (Store.freshStart's `fresh_start`). A fresh start
  // draws a line, and the reset already forgets the learned expenditure on the other side of it
  // (Store.FRESH_ALWAYS). The weight read has to forget it too: left to itself the first check-in
  // of a new run diffs the new plan against the old one's weigh-ins, and reports a rate belonging
  // to neither. Nothing is deleted - the chart still draws the lot - this is only what the DECISION
  // is allowed to read.
  // How much of a cycle a fresh-start-clipped baseline must still cover, and how many weigh-ins it
  // must still hold, before it is a baseline rather than scraps. 70% keeps a reset that lands a day
  // or two into a cycle usable; it rules out the handful of mornings left by one that lands late.
  var PREV_MIN_COVERAGE = 0.7;
  var PREV_MIN_WEIGHINS = 4;

  // ---- weekday balance ----
  // A weekly eating rhythm - big Friday and Saturday, a long Sunday walk, a light Monday - is real
  // scale noise and not fat: carbohydrate stores water alongside it, so the morning after a high day
  // reads heavy whatever the body composition did. Averaged over a WHOLE number of weeks that rhythm
  // cancels, because every weekday lands in the mean exactly once. Over eight or nine days it does
  // not: one weekday gets counted twice, and if that day happens to be the high one the mean is
  // pulled up (or down, if it's the light one). A cycle that ran a day or two long then reports a
  // rate the body never had, and it does so worst for exactly the people whose week has a shape.
  // So read a longer-than-a-week window over its last whole weeks and let the odd days fall off the
  // front. Returns the trimmed start, or null when there is nothing to trim.
  var WEEK_DAYS = 7;
  function wholeWeekStartISO(startISO, endISO) {
    var span = daysBetweenISO(startISO, endISO) + 1;
    if (!isFinite(span) || span < WEEK_DAYS) return null; // under a week: no rhythm to balance
    var keep = Math.floor(span / WEEK_DAYS) * WEEK_DAYS;
    if (keep === span) return null;                       // already whole weeks
    return shiftISOdays(endISO, -(keep - 1));
  }
  // The day a window should actually be read from. Balancing is a TRIM, so it is only worth doing
  // while what it leaves still holds enough mornings to average: an unbalanced mean over real data
  // beats a balanced one over scraps, which is the same line the fresh-start clip draws.
  function balancedWindowStart(ts, startISO, endISO) {
    var trimmed = wholeWeekStartISO(startISO, endISO);
    if (!trimmed) return startISO;
    var n = 0;
    for (var i = 0; i < ts.length; i++) {
      if (ts[i].date >= trimmed && ts[i].date <= endISO) n++;
    }
    return n >= PREV_MIN_WEIGHINS ? trimmed : startISO;
  }

  // ---- saying why the morning after a big day reads heavy ----
  // Every gram of carbohydrate stored as glycogen brings roughly 3 g of water with it, so a couple
  // of high days can put most of a kilo on the scale without a gram of fat having moved, and it
  // comes back off over the following mornings. The engine already knows not to act on that - the
  // trend and the cycle means are built to absorb it. The PERSON does not, and the reading they
  // reach for instead ("it stopped working") is the one that talks them into cutting harder on
  // water. So say it, on the morning it happens, next to the number that prompted the thought.
  // It only fires on a reading genuinely above its own trend: on a morning the scale behaved,
  // silence is the honest answer, and a note that appears every weekend regardless is furniture.
  // opts: { entries: [{date, scaleKg, trendKg}],  most recent last; the weigh-in log
  //         highDates: [iso],                     days the PLAN made high (the UI composes these
  //                                               from the cycling shape in force on each day)
  //         today, minAboveKg }
  // Returns { on: false } or { on: true, date, aboveKg, highDate, daysAfter }.
  var RHYTHM_MIN_ABOVE_KG = 0.2;   // under this the scale is just being a scale
  var RHYTHM_WINDOW_DAYS = 2;      // glycogen and the water on it clear over about two mornings
  function weekdayRhythm(opts) {
    var o = opts || {};
    var off = { on: false };
    var highs = o.highDates || [];
    if (!highs.length) return off;
    var ents = (o.entries || []).filter(function (e) {
      return e && e.scaleKg != null && e.trendKg != null && (!o.today || e.date <= o.today);
    });
    if (!ents.length) return off;
    var last = ents[ents.length - 1];
    var above = last.scaleKg - last.trendKg;
    var minAbove = o.minAboveKg != null ? +o.minAboveKg : RHYTHM_MIN_ABOVE_KG;
    if (!(above >= minAbove)) return off;
    // A high day only explains the mornings that FOLLOW it. Yesterday's big dinner is the usual
    // case; the morning after that still carries some of it, which is why the window is two.
    for (var k = 1; k <= RHYTHM_WINDOW_DAYS; k++) {
      var d = shiftISOdays(last.date, -k);
      if (highs.indexOf(d) !== -1) {
        return { on: true, date: last.date, aboveKg: round(above, 2), highDate: d, daysAfter: k,
                 weekday: weekdayOfISO(d) };
      }
    }
    return off;
  }

  function cycleMeans(opts) {
    var cs = opts.cycleStart, today = opts.today;
    var cycleDays = opts.cycleDays || Math.max(1, daysBetweenISO(cs, today) + 1);
    var floorISO = opts.floorISO || null;
    var ws = (opts.weights || []).filter(function (w) { return w && w.kg != null && (!floorISO || w.date >= floorISO); })
      .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    // Single weigh-in cadence: one reading per cycle, so EMA cycle means over a lone point add
    // nothing. Diff the two most recent raw weigh-ins directly, over their real gap.
    if (opts.weighCadence === 'single') {
      var curPts = ws.filter(function (w) { return w.date >= cs && w.date <= today; });
      var prevPts = ws.filter(function (w) { return w.date < cs; });
      var curPt = curPts.length ? curPts[curPts.length - 1] : null;
      var prevPt = prevPts.length ? prevPts[prevPts.length - 1] : null;
      return {
        cur: curPt ? curPt.kg : null, prev: prevPt ? prevPt.kg : null,
        // One reading IS the cycle here, so there is no mean lagging behind it to correct for.
        curNow: curPt ? curPt.kg : null, prevNow: prevPt ? prevPt.kg : null,
        curCycle: curPts.map(function (w) { return { date: w.date, weightKg: w.kg }; }),
        spanDays: (curPt && prevPt) ? Math.max(1, daysBetweenISO(prevPt.date, curPt.date)) : cycleDays,
        count: curPts.length, curDate: curPt ? curPt.date : null, prevDate: prevPt ? prevPt.date : null,
        // One reading per cycle is already taken on the same weekday each week, so there is no
        // weekday tilt to balance out and nothing to trim.
        weekAligned: false, curStart: cs, prevFrom: null,
        source: 'reading',
      };
    }
    // Cycle means diff SMOOTHED trend values (gap-aware EMA), not raw scale weights, so one odd
    // morning or a weigh-in gap cannot swing the read. The decision trend uses a faster alpha (0.3)
    // than the chart's 0.1: it still soaks up day-to-day water noise but lags only ~2 days, so the
    // measured rate tracks the CURRENT cycle instead of echoing last cycle's deficit (which would
    // bias the expenditure estimate and invite oscillation).
    var ts = trendSeries(ws.map(function (w) { return { date: w.date, weightKg: w.kg }; }), TREND_ALPHA);
    var prevWanted = shiftISOdays(cs, -cycleDays), prevEnd = shiftISOdays(cs, -1);
    // Clip the previous cycle at the line rather than abandoning it. A reset that lands mid-cycle
    // leaves a stretch that is still nearly a whole cycle of real weigh-ins, and throwing that away
    // sends an established user back through the first-cycle path - beginner treatment for someone
    // with a week of good data. What must not become a baseline is the SCRAPS: one or two mornings
    // that happened to survive, which is a comparison decided by where the line fell.
    var prevStart = (floorISO && prevWanted < floorISO) ? floorISO : prevWanted;
    var prevPartial = prevStart !== prevWanted;
    // Balance both windows on weekday before a single value is averaged out of them. Each is trimmed
    // from its own END, so the current window keeps the days nearest today and the baseline keeps the
    // days nearest the current window - the trim never widens the gap between the two means.
    var curFrom = balancedWindowStart(ts, cs, today);
    var prevFrom = balancedWindowStart(ts, prevStart, prevEnd);
    var curVals = [], prevVals = [], curCycle = [], curDays = [], prevDays = [];
    for (var i = 0; i < ts.length; i++) {
      var pnt = ts[i];
      if (pnt.date >= curFrom && pnt.date <= today) {
        curVals.push(pnt.trendKg); curCycle.push(pnt); curDays.push(daysBetweenISO(cs, pnt.date));
      } else if (pnt.date >= prevFrom && pnt.date <= prevEnd) {
        prevVals.push(pnt.trendKg); prevDays.push(daysBetweenISO(cs, pnt.date));
      }
    }
    // Scraps test, applied only to a window the line actually cut into. Both halves matter: the
    // stretch has to still SPAN most of a cycle, and it has to carry enough mornings to average.
    // Known limit, accepted rather than papered over: filtering at the line reseeds the EMA, so a
    // baseline sitting right against it is still in the smoothing's warm-up while the current cycle
    // has converged. On a falling series that reads a few percent UNDER the true rate. The safe
    // direction - it holds a cut rather than chasing one - and it fades as the window moves away
    // from the reset. Carrying the trend across the line instead would drag the pre-reset weights
    // back in, which is the thing floorISO exists to stop, and that error is far bigger.
    if (prevPartial) {
      var coverDays = daysBetweenISO(prevFrom, prevEnd) + 1;
      var needDays = Math.ceil(cycleDays * PREV_MIN_COVERAGE);
      var needWeighIns = Math.min(PREV_MIN_WEIGHINS, coverDays);
      if (coverDays < needDays || prevVals.length < needWeighIns) { prevVals = []; prevDays = []; }
    }
    // The span the rate is divided by is the gap between where the two means actually SIT in time,
    // not the nominal cycle length. With full coverage each mean sits at its window's midpoint and
    // the gap is exactly cycleDays, which is what this always assumed. With a clipped window it is
    // not, and dividing by cycleDays would state the movement over a span that never happened -
    // the one way a shortened baseline can genuinely mislead. Measuring it is what makes the
    // clipped baseline safe to use at all.
    var spanDays = cycleDays;
    if (prevVals.length && curVals.length) {
      var gap = mean(curDays) - mean(prevDays);
      if (gap > 0) spanDays = gap;
    }
    return {
      cur: curVals.length ? mean(curVals) : null, prev: prevVals.length ? mean(prevVals) : null,
      curNow: curVals.length ? curVals[curVals.length - 1] : null,
      prevNow: prevVals.length ? prevVals[prevVals.length - 1] : null,
      // True when the fresh-start line shortened the baseline and it was still good enough to use,
      // so the caller can say so rather than presenting it as an ordinary cycle-on-cycle read.
      prevPartial: prevPartial && prevVals.length > 0,
      // True when a longer-than-a-week window was trimmed back to whole weeks, so the caller can say
      // which days the rate was actually read over rather than implying the whole cycle.
      weekAligned: curFrom !== cs,
      curStart: curFrom, prevFrom: prevFrom,
      curCycle: curCycle, spanDays: spanDays, count: curVals.length,
      curDate: curCycle.length ? curCycle[curCycle.length - 1].date : null, prevDate: null,
      source: 'trend',
    };
  }

  /* ---- Matching the food to the weight change it explains ----
   *
   * The burn is read as food eaten minus what the scale moved. Both halves have to describe the SAME
   * days, or the sum is meaningless. The rate is read mean-to-mean (cycleMeans): last cycle's mean
   * against this cycle's, on a smoothed trend. That change happened across BOTH windows, centred on
   * the line between them and lagged a couple of days by the smoothing, so about half of it was
   * driven by the previous cycle's eating. Pairing it with this cycle's food alone charged the old
   * target's weight change to the new target's intake: after every cut the burn read low (by up to
   * ~400 kcal on real data), and the next cut built on that, so the error compounded rather than
   * washing out. That is the app failing to read its own corrections.
   *
   * The fix measures, rather than assumes, which days the rate covers. Eating on day d reaches the
   * scale from the morning of d+1, so a 1 kg step after d says how much day d moves the statistic.
   * Running that step through cycleMeans itself gives each day's share of the measured change: the
   * exact window, weekday balancing, clipping and smoothing lag included, so the food side can never
   * drift from the weight side again whatever cycleMeans does. The matched intake is the food on
   * those days weighted by those shares, and the shares sum to the span the change covers.
   *
   * Only days the caller trusts are passed in intakeByDate (complete logs, never an off-plan week).
   * When too little of the span is covered by them, the read is not attempted (null) rather than
   * filled in with a guess.
   *
   * It also says when the intake STEPPED between the two windows. A big change in what you eat moves
   * glycogen, and about 3 g of water with every gram, so the first week after one shows a drop (or a
   * rise) that is mostly not fat. That week is still read, but trusted less: see TRANSITION_*.
   */
  var MATCH_MIN_COVERAGE = 0.6;   // share of the span that needs trusted food under it
  var MATCH_LOOKBACK_DAYS = 28;   // the smoothing's memory past this is under 1%
  var TRANSITION_KCAL = 200;      // a step in average intake this big between windows moves glycogen
  var TRANSITION_CONF = 0.35;     // how much of a transition week's read is let through
  function matchedIntake(opts) {
    var ib = opts.intakeByDate;
    if (!ib) return null;
    var today = opts.today, cs = opts.cycleStart;
    var floorISO = opts.floorISO || null;
    var ws = (opts.weights || []).filter(function (w) { return w && w.kg != null && (!floorISO || w.date >= floorISO); });
    var base = cycleMeans(opts);
    if (base.cur == null || base.prev == null) return null;
    var dKg = base.cur - base.prev;
    var from = base.prevFrom || shiftISOdays(cs, -(opts.cycleDays || 7));
    var start = shiftISOdays(from, -MATCH_LOOKBACK_DAYS);
    if (floorISO && start < floorISO) start = floorISO;
    var kernel = {}, span = 0, covered = 0, kcalW = 0;
    for (var d = start; d < today; d = shiftISOdays(d, 1)) {
      var stepped = ws.map(function (w) { return { date: w.date, kg: w.date > d ? 1 : 0 }; });
      var cmS = cycleMeans(Object.assign({}, opts, { weights: stepped }));
      if (cmS.cur == null || cmS.prev == null) continue;
      var k = cmS.cur - cmS.prev;
      if (!(k > 1e-4)) continue;
      kernel[d] = k; span += k;
      if (ib[d] > 0) { covered += k; kcalW += k * ib[d]; }
    }
    if (!(span > 0.5)) return null;
    var coverage = covered / span;
    var out = { dKg: dKg, span: span, coverage: round(coverage, 3), kernel: kernel, kcal: covered > 0 ? kcalW / covered : null, kgMid: (base.cur + base.prev) / 2 };
    // Did the eating step between the two windows? Plain means over each window's trusted days.
    function avgIn(a, b) { var s = 0, n = 0; for (var x in ib) if (x >= a && x <= b && ib[x] > 0) { s += ib[x]; n++; } return n >= 3 ? s / n : null; }
    var curK = avgIn(base.curStart || cs, today), prevK = avgIn(from, shiftISOdays(cs, -1));
    if (curK != null && prevK != null && Math.abs(curK - prevK) >= TRANSITION_KCAL)
      out.transition = { fromKcal: round(prevK), toKcal: round(curK) };
    // ...or between the previous window and the one before it. The glycogen and the water on it take
    // a few mornings to move, so a step in eating at the very start of last week is still settling
    // inside last week's mean, and this week's comparison against it carries the tail of the same
    // water. Read at full weight, that tail is the one week the guard above misses: coming off a cut
    // to maintenance, a +1 kg refill read as fat trimmed 120-170 kcal off a correct maintenance and
    // lowered the learned burn with it (2758 -> 2586 in simulation of a real switch).
    else if (prevK != null) {
      var echoK = avgIn(shiftISOdays(from, -(opts.cycleDays || 7)), shiftISOdays(from, -1));
      if (echoK != null && Math.abs(prevK - echoK) >= TRANSITION_KCAL)
        out.transition = { fromKcal: round(echoK), toKcal: round(prevK), echo: true };
    }
    return out;
  }

  // The check-in after an off-plan week (and the one after that, if the week's water left too few
  // clean mornings to compare against). Nothing is read from it: the burn stays exactly as learned.
  // But a phase may have moved the PACE, and that change does not depend on reading anything, so it
  // still goes through, built on the burn already learned (carried to today's weight). Holding the
  // calories while the pace moves would leave the plan saying one rate and the food another.
  function afterOffPlanHold(opts, avgKcal, cycleDays) {
    var profile = opts.profile, cur = opts.currentTargets;
    var held = 'Your off-plan week is left out completely, food and weigh-ins, along with the first few mornings after it while its extra water clears. That leaves too few clean weigh-ins to compare this week against, and reading it on its own would mistake that water for fat, so your burn stays as it was.';
    var base = { changed: false, direction: 'unchanged', afterOffPlan: true, earlyPhase: true,
      reason: held + ' Your targets hold, and once a clean week is behind you the next check-in adjusts as normal.',
      estimate: { tdee: (opts.expenditure && opts.expenditure.kcal) || cur.kcal, avgKcal: round(avgKcal), weeklyChangeKg: null, days: cycleDays } };
    var ex = opts.expenditure, goal = profile.goalType;
    var ran = opts.prevRateKgPerWeek, now = Math.abs(profile.rateKgPerWeek || 0);
    if (!ex || !(ex.kcal > 0) || goal === 'maintain' || ran == null || !isFinite(+ran) || Math.abs(Math.abs(+ran) - now) < 0.01) return base;
    var perKg = burnPerKg(profile);
    var burn = +ex.kcal + ((ex.kg != null && isFinite(+ex.kg) && isFinite(+profile.weightKg)) ? perKg * (+profile.weightKg - +ex.kg) : 0);
    var delta = goalDailyDelta(goal, now) - goalDailyDelta(goal, Math.abs(+ran));
    var cap = clamp(round(0.10 * burn), 150, 350);
    var step = clamp(round(delta), -cap, cap);
    if (Math.abs(step) < 25) return base;
    var newKcal = Math.max(kcalFloor(profile), cur.kcal + step);
    var nt = macrosFromKcal(newKcal, profile);
    nt.estimatedTDEE = round(burn); nt.source = 'adaptive';
    var kg = function (v) { return profile.weight_unit === 'st_lb' ? (Math.abs(v) * 2.20462).toFixed(1) + ' lb' : Math.abs(v).toFixed(2) + ' kg'; };
    var dir = newKcal > cur.kcal ? 'up' : 'down';
    return Object.assign({}, base, { changed: true, direction: dir, deltaKcal: newKcal - cur.kcal, newTargets: nt,
      reason: held + ' Your pace has moved, though, from ' + kg(ran) + ' to ' + kg(now) + ' a week, and that needs no reading, so on the burn already learned I\'m '
        + (dir === 'up' ? 'giving you back ' : 'taking off ') + Math.abs(newKcal - cur.kcal) + ' kcal, so ' + newKcal + ' a day from here. Once a clean week is behind you the next check-in adjusts as normal.' });
  }

  function checkInDecision(opts) {
    var cs = opts.cycleStart, today = opts.today;
    var cycleDays = opts.cycleDays || Math.max(1, daysBetweenISO(cs, today) + 1);
    var kbd = opts.kcalByDate || {};
    var tbd = opts.targetByDate || {};
    var vals = [], completeDays = 0, todayComplete = false;
    for (var d in kbd) {
      if (d < cs || d > today) continue;
      if (!(kbd[d] > 0)) continue;
      if (!isCompleteDay(kbd[d], tbd[d])) continue;
      vals.push(kbd[d]); completeDays++;
      if (d === today) todayComplete = true;
    }
    // The days that could have been finished by now: the check-in day only counts once it is logged.
    var logWindowDays = Math.max(1, cycleDays - (todayComplete ? 0 : 1));
    var wOnly = opts.mode === 'weightOnly';
    // Balance lane needs real logged intake; the weight-only lane doesn't, so skip the logs gate there.
    if (!wOnly && vals.length < 3) return { status: 'needdata', reasonCode: 'logs', completeDays: completeDays };
    var avgKcal = vals.length ? mean(vals) : null;
    var cm = cycleMeans(opts);
    // A rate read with the food (or, weight-only, the plan) that actually drove it. null when the
    // caller passed no wider history or too little of the span is trusted; callers then fall back.
    function matchedEstimate(byDate, weightOnly) {
      if (!byDate) return null;
      var m = matchedIntake(Object.assign({}, opts, { intakeByDate: byDate }));
      if (!m || m.kcal == null || m.coverage < MATCH_MIN_COVERAGE) return null;
      var perDay = m.dKg / m.span;
      var e = { tdee: round(m.kcal - perDay * KCAL_PER_KG), avgKcal: round(m.kcal), weeklyChangeKg: round(perDay * 7, 3), days: cycleDays, kgMid: round(m.kgMid, 2),
        matched: { span: round(m.span, 1), coverage: m.coverage } };
      if (weightOnly) e.weightOnly = true;
      if (m.transition) e.transition = m.transition;
      return e;
    }
    // A week straight after a big change in eating is mostly glycogen and water on the scale, so its
    // read goes into the burn at TRANSITION_CONF of its usual weight, and moves the target less.
    // The water's direction is known, so is the way it bends the read: eating more refills glycogen and
    // makes the burn read LOW, eating less drains it and makes it read HIGH. A read landing on that side
    // of the burn already learned is the water talking and moves nothing; one landing on the far side
    // is despite the water, so it still counts (at the reduced weight).
    function confFor(e) {
      if (!e || !e.transition) return opts.confScale;
      var base = (opts.confScale != null && isFinite(+opts.confScale) ? clamp(+opts.confScale, 0, 1) : 1);
      var known = opts.expenditure && +opts.expenditure.kcal > 0 ? +opts.expenditure.kcal : null;
      if (known != null && isFinite(+e.tdee)) {
        var up = e.transition.toKcal > e.transition.fromKcal;
        if (up ? +e.tdee < known : +e.tdee > known) { e.transition.waterSide = true; return 0; }
      }
      return base * TRANSITION_CONF;
    }
    var curAvg = cm.cur, prevAvg = cm.prev, curCycle = cm.curCycle, spanDaysForRate = cm.spanDays;
    if (opts.weighCadence === 'single') {
      if (curAvg == null) return { status: 'needdata', reasonCode: 'weighins', completeDays: completeDays };
      if (prevAvg == null) {
        // First single weigh-in ever: nothing to diff, so hold and let this reading set the baseline.
        return { status: 'proposed', changed: false, earlyPhase: true, direction: 'unchanged', completeDays: completeDays,
          expectedKgPerWeek: 0, actualKgPerWeek: 0, plateau: { plateau: false, cycles: 0 },
          reason: 'This weigh-in sets your baseline. On a single weekly weigh-in I need two readings to see a trend, so I\'m holding your targets. Weigh in again on your next check-in and I\'ll retune.',
          estimate: { tdee: (opts.expenditure && opts.expenditure.kcal) || opts.currentTargets.kcal, avgKcal: opts.currentTargets.kcal, weeklyChangeKg: 0, days: cycleDays, weightOnly: wOnly } };
      }
    }
    var result;
    if (wOnly) {
      // Weight-only lane: assume intake tracked the current target and read the trend for the actual
      // rate. The implied burn (target minus what the scale moved) feeds the same desired-target math;
      // when on-track the rate gap is ~0 and it holds, so what was actually eaten never needs knowing.
      var curKcal = opts.currentTargets.kcal;
      var expW = opts.profile.goalType === 'cut' ? -Math.abs(opts.profile.rateKgPerWeek || 0) : opts.profile.goalType === 'gain' ? Math.abs(opts.profile.rateKgPerWeek || 0) : 0;
      if (prevAvg == null && opts.afterOffPlan) {
        result = afterOffPlanHold(opts, curKcal, cycleDays);
      } else if (prevAvg == null) {
        // First cycle on the scale alone is water-heavy and noisy; hold and let a full cycle settle.
        if (curCycle.length < 3) return { status: 'needdata', reasonCode: 'weighins', completeDays: completeDays };
        var xsW = curCycle.map(function (w) { return daysBetweenISO(cs, w.date); });
        var ysW = curCycle.map(function (w) { return w.weightKg; });
        var wChg = theilSen(xsW, ysW).slope * 7;
        result = { changed: false, earlyPhase: true, direction: 'unchanged', expectedKgPerWeek: round(expW, 2), actualKgPerWeek: round(wChg, 3),
          reason: 'First cycle on weigh-ins alone is a noisy, water-heavy read, so I\'m holding your targets. Keep weighing in across a full cycle and I\'ll steer from your settled trend.',
          estimate: { tdee: round(curKcal - (wChg * KCAL_PER_KG) / 7), avgKcal: round(curKcal), weeklyChangeKg: round(wChg, 3), days: cycleDays, weightOnly: true } };
      } else {
        if (curAvg == null) return { status: 'needdata', reasonCode: 'weighins', completeDays: completeDays };
        var wChg2 = ((curAvg - prevAvg) / spanDaysForRate) * 7;
        // Assumed intake is the plan, so it has to be the plan that was in force over the days the
        // rate covers, not just today's: see matchedIntake.
        var estW = matchedEstimate(opts.plannedByDate, true)
          || { tdee: round(curKcal - (wChg2 * KCAL_PER_KG) / 7), avgKcal: round(curKcal), weeklyChangeKg: round(wChg2, 3), days: cycleDays, weightOnly: true, kgMid: round((curAvg + prevAvg) / 2, 2) };
        result = weeklyAdjust({ profile: opts.profile, currentTargets: opts.currentTargets, estimate: estW, adherenceDays: completeDays, weighDays: opts.weighDays, minDays: opts.minDays, periodDays: opts.periodDays || cycleDays, expenditure: opts.expenditure, waterHigh: opts.waterHigh, mode: 'weightOnly', weighCadence: opts.weighCadence, confScale: confFor(estW), prevRateKgPerWeek: opts.prevRateKgPerWeek });
      }
    } else if (prevAvg == null && opts.afterOffPlan) {
      // The week before was off plan and is left out entirely, scale included, so this week has no
      // baseline. It is also the week that week's extra food, salt and glycogen drain off in, so read
      // on its own it looks like fast fat loss and over-reads the burn (in simulation: +90 to +170 kcal
      // of bias, and dieters given visibly too much food). So it teaches the app nothing: targets and
      // burn stay exactly as they are, and it becomes the baseline the next check-in reads from.
      result = afterOffPlanHold(opts, avgKcal, cycleDays);
    } else if (prevAvg == null) {
      // First cycle: no previous-cycle baseline. A one-week EMA is still dominated by where it
      // started, so read the slope robustly (Theil-Sen) from the RAW weigh-ins instead; earlyAdjust
      // applies its own heavy water/noise discount on top.
      if (curCycle.length < 3) return { status: 'needdata', reasonCode: 'weighins', completeDays: completeDays };
      var xs = curCycle.map(function (w) { return daysBetweenISO(cs, w.date); });
      var ys = curCycle.map(function (w) { return w.weightKg; });
      var weeklyChangeKg = theilSen(xs, ys).slope * 7;
      var est = { tdee: round(avgKcal - (weeklyChangeKg * KCAL_PER_KG) / 7), avgKcal: round(avgKcal), weeklyChangeKg: round(weeklyChangeKg, 3), days: cycleDays, kgMid: round(mean(ys), 2) };
      result = earlyAdjust({ profile: opts.profile, currentTargets: opts.currentTargets, estimate: est, adherenceDays: completeDays, weighDays: opts.weighDays, minDays: opts.minDays, periodDays: opts.periodDays || cycleDays, earlyCap: opts.earlyCap || 150, waterHigh: opts.waterHigh });
      // The early estimate is water-contaminated, so it nudges the smoothed expenditure only gently.
      if (opts.expenditure && result.estimate) result.expenditure = updateExpenditure(opts.expenditure, result.estimate.tdee, 0.3, null,
        isFinite(+opts.profile.weightKg) ? { perKg: burnPerKg(opts.profile), nowKg: +opts.profile.weightKg, estKg: est.kgMid } : null);
    } else {
      // The food that explains the weight change, not just this window's (see matchedIntake). The
      // window-only pairing is kept for callers that don't pass the wider history, and for spans
      // too thinly covered by trusted logs to match honestly.
      var est2 = matchedEstimate(opts.intakeByDate, false)
        || Object.assign(estimateExpenditure({ dailyKcal: vals, trendStartKg: prevAvg, trendEndKg: curAvg, days: spanDaysForRate }), { kgMid: round((curAvg + prevAvg) / 2, 2) });
      result = weeklyAdjust({ profile: opts.profile, currentTargets: opts.currentTargets, estimate: est2, adherenceDays: completeDays, weighDays: opts.weighDays, minDays: opts.minDays, periodDays: opts.periodDays || cycleDays, expenditure: opts.expenditure, waterHigh: opts.waterHigh, weighCadence: opts.weighCadence, confScale: confFor(est2), logWindow: logWindowDays, prevRateKgPerWeek: opts.prevRateKgPerWeek });
    }
    // Two strikes and the food log is out. Holding once on a suspicious log is prudent; holding every
    // cycle is a dead end, because the person whose log never reconciles is exactly the person whose
    // plan never adapts. When the previous check-in flagged under-reporting and this one does too,
    // stop waiting for a log we don't believe and steer from the scale instead, which is what the
    // weight-only lane already exists to do.
    var priorFlagged = (function () {
      var cis = opts.checkins || [];
      for (var i = cis.length - 1; i >= 0; i--) if (cis[i] && cis[i].underReport != null) return !!cis[i].underReport;
      return false;
    })();
    // A declared window is the most likely thing in the world to make the food log and the scale
    // disagree, so it must never be the thing that permanently switches someone off their food log.
    if (result.underReportFlagged && priorFlagged && !wOnly && !opts.plannedDays && curAvg != null && prevAvg != null) {
      var curKcalS = opts.currentTargets.kcal;
      var wChgS = ((curAvg - prevAvg) / spanDaysForRate) * 7;
      var estS = { tdee: round(curKcalS - (wChgS * KCAL_PER_KG) / 7), avgKcal: round(curKcalS), weeklyChangeKg: round(wChgS, 3), days: cycleDays, weightOnly: true, kgMid: round((curAvg + prevAvg) / 2, 2) };
      var switched = weeklyAdjust({ profile: opts.profile, currentTargets: opts.currentTargets, estimate: estS, adherenceDays: completeDays, weighDays: opts.weighDays, minDays: opts.minDays, periodDays: opts.periodDays || cycleDays, expenditure: opts.expenditure, waterHigh: opts.waterHigh, mode: 'weightOnly', weighCadence: opts.weighCadence, confScale: opts.confScale });
      switched.laneSwitched = 'weightOnly';
      switched.underReportFlagged = true;
      switched.reason = 'Your food log and your scale have disagreed two cycles running, so I\'m going to stop trying to reconcile them and steer from your weigh-ins alone. ' + (switched.reason || '');
      result = switched;
    }
    // Say when this week's read went in at reduced weight, and why, so a big drop on the scale that
    // moved the number less than expected isn't left looking like the app ignoring it.
    var tr = result.estimate && result.estimate.transition;
    if (tr && result.reason && !result.laneSwitched) {
      result.transition = tr;
      var down = tr.toKcal < tr.fromKcal;
      // A read on the water's side of the learned burn was left out of it entirely (see confFor).
      var weighed = tr.waterSide ? 'Your burn stays as it was learned, because this week\'s read leans exactly the way that water pushes it.'
        : 'I\'ve counted it at about a third of its usual weight.';
      result.reason += tr.echo
        ? ' Your eating ' + (down ? 'dropped' : 'rose') + ' from about ' + tr.fromKcal + ' to ' + tr.toKcal
          + ' kcal a day at the start of last week, and the stored carbs and the water held with them were still ' + (down ? 'draining' : 'refilling')
          + ' over its first few mornings, so part of the ' + (down ? 'drop' : 'rise') + ' since then isn\'t fat. ' + weighed + ' From next week the read is clean.'
        : ' Your eating ' + (down ? 'dropped' : 'rose') + ' from about ' + tr.fromKcal + ' to ' + tr.toKcal
          + ' kcal a day between these two weeks, and a change that size ' + (down ? 'drains' : 'refills') + ' stored carbs and the water held with them, so part of this week\'s '
          + (down ? 'drop' : 'rise') + ' isn\'t fat. ' + weighed + ' Next week gets the same care while the last of it settles.';
    }
    result.status = 'proposed';
    result.completeDays = completeDays;
    // Plateau: judge history plus this cycle's outcome.
    var hist = (opts.checkins || []).slice();
    hist.push({ adhered: true, weeklyChangeKg: result.estimate ? result.estimate.weeklyChangeKg : null, deltaKcal: result.changed ? result.deltaKcal : 0 });
    result.plateau = detectPlateau(hist, opts.profile && opts.profile.goalType);
    return result;
  }

  // date helpers (engine-local, ISO 'YYYY-MM-DD', UTC-safe)
  function shiftISOdays(iso, delta) { var t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + delta); return t.toISOString().slice(0, 10); }
  function daysBetweenISO(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }

  // ---- Daily steps ---------------------------------------------------------------------------
  // Average steps over the days that actually HAVE a reading in [startISO, endISO] (0/blank days are
  // ignored, not counted as zero, so a day with no sync doesn't drag the average down). null if none.
  function avgStepsInRange(stepsMap, startISO, endISO) {
    if (!stepsMap) return null;
    var sum = 0, n = 0;
    for (var k in stepsMap) {
      if (!Object.prototype.hasOwnProperty.call(stepsMap, k)) continue;
      if (k < startISO || k > endISO) continue;
      var v = +stepsMap[k];
      if (isFinite(v) && v > 0) { sum += v; n++; }
    }
    return n ? { avg: Math.round(sum / n), days: n } : null;
  }

  // Steps-first coaching signal. The deterministic calorie engine has ALREADY decided this cycle's
  // number; this only decides which LEVER the coach should LEAD with. When progress is short of the
  // target rate, a good coach lifts NEAT (daily steps) before cutting food: so if steps are low or
  // have dropped, recommend raising them first; if steps are already solid, the small calorie move is
  // the honest lever. Pure and side-effect free. { hasData:false } when there's no step data to use.
  //   opts: { thisCycle:{avg,days}|null, prevCycle:{avg,days}|null, baseline:Number, behindTarget:Bool }
  function stepsCoaching(opts) {
    opts = opts || {};
    var thisC = opts.thisCycle, prevC = opts.prevCycle;
    var baseline = +opts.baseline || 0;          // activity-band assumed steps/day
    var behind = !!opts.behindTarget;            // slower than target this cycle (engine wants to cut)
    if (!thisC || !isFinite(+thisC.avg)) return { hasData: false };
    var avg = Math.round(+thisC.avg);
    var DROP = 750, LOW = 500;                   // material thresholds (step-count noise floor)
    var droppedVsPrev = !!(prevC && isFinite(+prevC.avg) && avg < prevC.avg - DROP);
    var belowBaseline = baseline > 0 && avg < baseline - LOW;
    // Where to aim when we want more NEAT: back to your usual level (baseline / last cycle) or a bump.
    var aims = [baseline, prevC && prevC.avg, avg + 2000].filter(function (x) { return isFinite(x) && x > 0; });
    var suggestTarget = aims.length ? Math.round(Math.max.apply(null, aims) / 500) * 500 : null;
    var lever = 'none';
    if (behind && (droppedVsPrev || belowBaseline)) lever = 'steps';   // lift steps before touching food
    else if (behind) lever = 'calories';                               // steps solid; the calorie move stands
    return {
      hasData: true, avg: avg, days: thisC.days,
      prevAvg: (prevC && isFinite(+prevC.avg)) ? Math.round(+prevC.avg) : null,
      baseline: baseline || null, droppedVsPrev: droppedVsPrev, belowBaseline: belowBaseline,
      lever: lever, suggestTarget: lever === 'steps' ? suggestTarget : null,
    };
  }

  // ---- week plans: what the user told us is coming ---------------------------------------------
  // A declared window (a holiday, an illness, a big event) with four dials. Only ONE of them moves
  // calories: the rate they said they'd be happy with. The eating/moving/data dials set expectations,
  // seed the suggested rate, and protect the check-in maths, but they never independently shift the
  // target, because stacking them would count the same week three times over.
  function planCovers(plan, iso) { return !!plan && !!plan.start && !!plan.end && iso >= plan.start && iso <= plan.end; }
  function weekPlanOn(plans, iso) {
    var list = plans || [];
    for (var i = list.length - 1; i >= 0; i--) if (planCovers(list[i], iso)) return list[i];
    return null;
  }
  function plannedDaysBetween(plans, startISO, endISO) {
    if (!plans || !plans.length || !startISO || !endISO) return 0;
    var n = 0, d = startISO;
    while (d <= endISO) { if (weekPlanOn(plans, d)) n++; d = shiftISOdays(d, 1); }
    return n;
  }
  // The calories a day somebody NAMED for this window ("2,200 while I'm away"), or 0. It beats the
  // rate, and it is the only thing that can move a Maintain goal, which has no pace to ease.
  function planDayKcal(plan) { return plan && +plan.dayKcal > 0 ? Math.round(+plan.dayKcal) : 0; }
  // Evening out and check-ins wait for this window to end. Written only by windows declared since the
  // flag existed, so one already saved keeps behaving as it did.
  function planPausedOn(plans, iso) {
    var pl = weekPlanOn(plans, iso);
    return pl && pl.pause ? pl : null;
  }
  // The last day of the newest paused window that was over before `iso`, or null.
  function planPauseEndedBefore(plans, iso) {
    return (plans || []).reduce(function (m, pl) {
      return pl && pl.pause && pl.start && pl.end && pl.end < iso && (!m || pl.end > m) ? pl.end : m;
    }, null);
  }
  // The rate this window is steering to. 'hold' is an explicit maintenance break (MATADOR-style),
  // which is a legitimate plan rather than a failed week.
  function planRate(plan, profile) {
    if (!plan) return null;
    // A window eaten at a number they named has no pace: the calories are the whole of the deal.
    if (planDayKcal(plan)) return null;
    // `hold` is an explicit maintenance break. It used to be one of three `intent` values, but the
    // other two were indistinguishable: the rate is asked outright a screen later, so "push" and
    // "ease" both just meant "whatever they picked".
    if (plan.hold || plan.intent === 'hold') return 0;
    if (plan.acceptRateKgPerWeek != null) return Math.abs(plan.acceptRateKgPerWeek);
    return Math.abs((profile && profile.rateKgPerWeek) || 0);
  }
  // Daily calorie shift for a day inside a window. Positive means eat more. Never makes a window
  // harder than the normal plan: a declared week is for bending, not for tightening. The exception is
  // a number they typed themselves, which is taken as said (never under the floor) and needs the
  // day's base to be turned into a shift.
  function planKcalDelta(plan, profile, baseKcal, floorKcal) {
    var named = planDayKcal(plan);
    if (named) return baseKcal > 0 ? Math.max(floorKcal == null ? kcalFloor(profile) : floorKcal, named) - baseKcal : 0;
    if (!plan || !profile || profile.goalType === 'maintain') return 0;
    var normal = Math.abs(profile.rateKgPerWeek || 0);
    var accepted = planRate(plan, profile);
    var given = normal - accepted;
    if (!(given > 0)) return 0;
    var sign = profile.goalType === 'cut' ? 1 : -1;
    return sign * round((given * KCAL_PER_KG) / 7);
  }
  // A big day inside a window (the wedding, the Saturday out) is not a week-long shift: it is one
  // day up, paid for by the others. This redistribution nets to zero across the window, so the rate
  // the user agreed to still lands; only the shape inside it changes.
  // The shape INSIDE a window can be edited while the window runs, so it needs the same protection
  // the standing rhythm gets from cyclingHistory: a day already eaten keeps the shape it ran under.
  // `plan.shapeHistory` is the append-only record of outgoing shapes, oldest first:
  // [{ from, to, highDays, deltaPct }], each covering the days it actually governed. A day outside
  // every recorded stretch takes the live shape (plan.highDays/deltaPct), which is the whole window
  // when there is no history at all: every window created before this existed.
  //
  // What this returns is only WHICH shape a day ran under. The redistribution span stays the whole
  // window, deliberately. Narrowing it to the recorded stretch looks tidier and is wrong: Monday was
  // paying for a Friday four days away, so scoring Monday against a Monday-to-Tuesday stretch drops
  // that payment and restates the very day this exists to protect.
  function planShapeOn(plan, iso) {
    var hist = plan && plan.shapeHistory;
    if (hist && hist.length) {
      for (var i = 0; i < hist.length; i++) {
        var h = hist[i];
        if (h && h.from && h.to && iso >= h.from && iso <= h.to) {
          return { highDays: h.highDays || [], deltaPct: h.deltaPct };
        }
      }
    }
    return { highDays: (plan && plan.highDays) || [], deltaPct: plan && plan.deltaPct };
  }
  // `settleEnd` is the last day the boost may be paid back over: the day before the next weigh-in.
  // Without it the sums have to balance inside the window, which on a short trip is brutal - four
  // big days of a five-day trip leave ONE day to pay for all four, and it lands on the floor with
  // nothing anybody can do about it. The week, not the trip, is the accounting period people
  // actually have in mind, so the days between coming home and weighing in take a share too.
  // Omitted (or before the window ends) it settles inside the window, exactly as it always did.
  function planDayDelta(plan, profile, iso, baseKcal, floorKcal, settleEnd) {
    if (!plan || !plan.start || !plan.end) return planKcalDelta(plan, profile, baseKcal, floorKcal);
    // The eased rate is the deal for the DAYS AWAY. A settling day is a normal day that happens to
    // be helping pay for the trip, so it gets the share and not the lift.
    var away = iso >= plan.start && iso <= plan.end;
    var flat = away ? planKcalDelta(plan, profile, baseKcal, floorKcal) : 0;
    var spanEnd = (settleEnd && settleEnd > plan.end) ? settleEnd : plan.end;
    if (iso > spanEnd || iso < plan.start) return flat;
    var seg = planShapeOn(plan, iso);
    var hi = (seg.highDays || []).filter(function (d) { return d >= plan.start && d <= spanEnd; });
    if (!hi.length) return flat;
    var base = baseKcal || 0;
    var floor = floorKcal == null ? KCAL_FLOOR : floorKcal;
    var boost = Math.round((planDayKcal(plan) || base) * (seg.deltaPct == null ? 0.25 : seg.deltaPct));
    // Big days on top: nobody pays, so the other days stay exactly where they are.
    if (plan.highFree) return hi.indexOf(iso) >= 0 ? flat + Math.max(0, boost) : flat;
    var awayFlat = planKcalDelta(plan, profile, base, floor);
    // What a day comes to with no big days at all: the agreed rate and nothing else. This is the
    // number each payer is giving up FROM, and it differs between a day away and a day at home.
    function natural(d) { return base + ((d >= plan.start && d <= plan.end) ? awayFlat : 0); }
    // Every day of the span that is not a big day, in date order (the order fixes the rounding
    // below, so a day's share never depends on which day happens to be asked for).
    var lows = [];
    for (var d = plan.start; d <= spanEnd; d = shiftISOdays(d, 1)) if (hi.indexOf(d) < 0) lows.push(d);
    // Nothing left to pay for the boost (every day is a big day), so drop it rather than hand out
    // free calories the agreed rate never accounted for.
    if (!lows.length) return flat;

    // Each payer gives up a share of its OWN room above the floor, rather than every payer landing
    // on the same absolute number. Those are the same arithmetic while every day of the span is a
    // day away, and they part company the moment settling days join it. Equalising the number is
    // what people first reach for, and it is wrong in a way that is hard to unsee: on a plan whose
    // base target already sits near the floor, a Sunday still abroad (base + the whole eased rate)
    // and a Tuesday at home (base) get averaged, so the trip day is crushed by hundreds of calories
    // to hand the home days a rise nobody asked for. Room above the floor is what a day can
    // actually give, so it is what it is asked for: a day already at the floor pays nothing, and
    // the days with the most slack carry the most. The span still nets to the agreed rate.
    var room = 0, i;
    for (i = 0; i < lows.length; i++) room += Math.max(0, natural(lows[i]) - floor);
    if (!(room > 0)) return flat;                        // nobody has anything to give
    // The days doing the paying have to stay above the safety floor. Rather than let them be driven
    // under and clamped back up by composeDayTarget - which silently puts the span ABOVE the rate
    // that was agreed for it, while the screen promises the others cover it - the boost gives way.
    var maxBoost = Math.floor(room / hi.length);
    if (maxBoost < boost) boost = maxBoost;
    if (boost <= 0) return flat;
    if (hi.indexOf(iso) >= 0) return flat + boost;
    // Shares are rounded off a RUNNING total rather than one at a time, so they add up to the cost
    // exactly and the span nets to zero to the kcal instead of drifting by a few per payer.
    var cost = boost * hi.length, cum = 0, before = 0;
    for (i = 0; i < lows.length; i++) {
      before = Math.round(cost * cum / room);
      cum += Math.max(0, natural(lows[i]) - floor);
      if (lows[i] === iso) return flat - (Math.round(cost * cum / room) - before);
    }
    return flat;
  }
  // After a window closes, the scale is still carrying travel water and salt. Ease back over a
  // stretch as long as the window was, capped at a week (the Oura Rest Mode model).
  function planRecoveryOn(plans, iso) {
    var list = plans || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var pl = list[i];
      if (!pl || !pl.start || !pl.end || iso <= pl.end) continue;
      var span = Math.max(1, daysBetweenISO(pl.start, pl.end) + 1);
      var ease = Math.min(7, span);
      if (daysBetweenISO(pl.end, iso) <= ease) return pl;
    }
    return null;
  }
  // The next window that hasn't started yet. A window declared at check-in is usually for NEXT week,
  // so between declaring it and it starting there is a stretch where the app knows about it and says
  // nothing anywhere. That gap is what makes people think the declaration didn't take.
  function upcomingPlanOn(plans, iso, withinDays) {
    var horizon = withinDays == null ? 14 : withinDays;
    var best = null;
    (plans || []).forEach(function (pl) {
      if (!pl || !pl.start || !pl.end || pl.start <= iso) return;
      var away = daysBetweenISO(iso, pl.start);
      if (away > horizon) return;
      if (!best || pl.start < best.start) best = pl;
    });
    return best;
  }
  // Does this person keep doing the same thing? Only claims a pattern when there is one: at least
  // three windows of a kind, gaps that actually agree with each other, and a next date near enough
  // to be worth mentioning. Anything looser and the app would be guessing out loud, which is worse
  // than saying nothing.
  function recurringPlanHint(plans, todayISO) {
    var byKind = {};
    (plans || []).forEach(function (w) {
      if (!w || !w.kind || !w.start || w.start > todayISO) return;
      (byKind[w.kind] = byKind[w.kind] || []).push(w);
    });
    var best = null;
    for (var kind in byKind) {
      var list = byKind[kind].sort(function (a, b) { return a.start < b.start ? -1 : 1; });
      if (list.length < 3) continue;
      var gaps = [];
      for (var i = 1; i < list.length; i++) gaps.push(daysBetweenISO(list[i - 1].start, list[i].start));
      var avg = mean(gaps);
      if (!(avg >= 10 && avg <= 120)) continue;                 // not a rhythm we can speak to
      // The gaps have to agree. One trip in March and one in August is not "every five months".
      var spread = Math.max.apply(null, gaps) - Math.min.apply(null, gaps);
      if (spread > Math.max(7, avg * 0.4)) continue;
      var last = list[list.length - 1];
      var due = shiftISOdays(last.start, Math.round(avg));
      var daysAway = daysBetweenISO(todayISO, due);
      if (daysAway < 0 || daysAway > 14) continue;              // only when it is actually near
      var span = Math.max(1, daysBetweenISO(last.start, last.end) + 1);
      var cand = { kind: kind, label: last.label, everyDays: Math.round(avg), dueISO: due, daysAway: daysAway,
        spanDays: span, acceptRateKgPerWeek: last.acceptRateKgPerWeek, data: last.data, count: list.length };
      if (!best || cand.daysAway < best.daysAway) best = cand;
    }
    return best;
  }
  // Home early, or home on time and only getting round to saying so now. A window is declared before
  // it happens, off a guess at when the trip ends, and the guess is often long: people come back a
  // day early, or the flight they padded for landed on time. Until the declared end passes, the app
  // goes on easing the target, excusing the scale and forgiving the log for someone who is sitting at
  // their own kitchen table, and the only way out was to find the window in settings and retype its
  // end date.
  //
  // This is deliberately not a cancel. The days already spent away were really spent away: their
  // eased targets stand, the weigh-ins they were excused stay excused, and a big day the other days
  // have already paid for keeps what it was given. So the window keeps every day up to YESTERDAY and
  // simply stops covering `iso` onwards. Nothing behind today is restated, which is the same promise
  // the rate makes once a window is running, and today is handed straight back to the normal plan.
  //
  // Returns the patch to apply, or null when there is nothing to end. `remove` is the degenerate
  // case: a window that never ran a single day is not a trip anybody came home from, it is a plan
  // they no longer want, and leaving a zero-day window behind would only clutter the history.
  function planHomeEarly(plan, iso) {
    if (!plan || !plan.start || !plan.end || !iso) return null;
    if (plan.end < iso) return null;                  // already over
    if (plan.start >= iso) return { remove: true };   // not a day of it has run
    var end = shiftISOdays(iso, -1);
    // A big day nobody is away for is not a big day. Dropping it matters beyond tidiness: the
    // settle span runs past the window's end, so a boost left behind here would go on being paid
    // for by days at home that no longer owe it anything.
    var live = (plan.highDays || []).filter(function (d) { return d <= end; });
    var hist = (plan.shapeHistory || []).map(function (h) {
      return Object.assign({}, h, { highDays: (h.highDays || []).filter(function (d) { return d <= end; }) });
    });
    return {
      remove: false, end: end, highDays: live, shapeHistory: hist,
      dropped: ((plan.highDays || []).length - live.length),
    };
  }
  // One call for everything the app needs to know about declared windows around a date.
  function weekPlanContext(plans, iso) {
    var active = weekPlanOn(plans, iso);
    var recovering = active ? null : planRecoveryOn(plans, iso);
    return {
      active: active, recovering: recovering,
      // Declared but not started yet. Never competes with a window that is actually running: what
      // is happening today is always the more useful thing to say.
      upcoming: active ? null : upcomingPlanOn(plans, iso),
      // Both states mean the scale is untrustworthy in the same direction, so both reuse the
      // hold-rather-than-cut path the menstrual water-weight logic already drives.
      waterHigh: !!(active || recovering),
    };
  }

  /* THE CYCLE STRIP'S STATE, on Today.
     The strip earns its height rather than taking it: one row on an ordinary morning, taller only
     when it has something to add. Which of the four it is, is a decision rather than a rendering
     detail, so it lives here where it can be tested rather than inside the component.

     The order is a precedence, and it is deliberate. A check-in that is DUE outranks a thin read,
     because checking in is the thing that would fix the thin read - telling someone their data is
     patchy while hiding the button that acts on it is the fault this whole strip exists to correct.
     And no verdict at all outranks everything, because there is nothing yet to be due about.

     `thin` is the same test VerdictCard applies to its own caveat, and it is deliberately NOT
     applied to a young cycle: a cycle that started yesterday is not thin data, it is a new cycle,
     and "0 of 1 days logged" the morning after a check-in undercuts a verdict read off three weeks
     of trend that has not moved at all. */
  function cycleStripState(o) {
    o = o || {};
    if (!o.verdict) return 'empty';
    if (o.checkin && o.checkin.due) return 'due';
    var c = o.coverage;
    if (c && c.logWindow >= 4 && (c.logged < Math.ceil(c.logWindow * 0.6) || c.weighed < 2)) return 'thin';
    return 'rest';
  }

  // ---- Phases: a goal weight by a date ----
  // A phase is "reach X kg by this date". The user names the weight and the date; everything else
  // (the rate, whether it is safe, where they should be each week, how the rate moves when they
  // fall behind) is worked out here from what the app already knows about them. These are pure so
  // the setup screen, the check-in and the tests all read the same arithmetic.

  // Rate limits as a share of bodyweight per week. `ok` is the evidence-backed range (rateGuidance's
  // cap); between ok and hard the user must confirm, past hard the app will not set it. Lean
  // dieters sit a step lower, as rateGuidance already does, and gains are kept slow.
  var PHASE_LIMITS = { cut: { ok: 0.01, hard: 0.0125 }, cutLean: { ok: 0.0075, hard: 0.01 }, gain: { ok: 0.005, hard: 0.0075 } };
  function phaseLimits(p) {
    var bw = (p && p.weightKg) || 0;
    var lean = p && p.bodyFatPct != null && ((p.sex === 'male' && p.bodyFatPct < 12) || (p.sex !== 'male' && p.bodyFatPct < 20));
    var L = p && p.goalType === 'gain' ? PHASE_LIMITS.gain : lean ? PHASE_LIMITS.cutLean : PHASE_LIMITS.cut;
    return { okPct: L.ok, hardPct: L.hard, okKg: round(bw * L.ok, 2), hardKg: round(bw * L.hard, 2) };
  }
  // kg a week needed to get from nowKg to goalKg between two dates. Always positive; the direction
  // is the goal's. A deadline today or in the past has no rate to give.
  function deadlineRate(nowKg, goalKg, fromISO, endISO) {
    var days = daysBetweenISO(fromISO, endISO);
    if (!(days > 0) || nowKg == null || goalKg == null) return null;
    return round(Math.abs(goalKg - nowKg) / (days / 7), 3);
  }
  // Can this goal be reached by this date, and at what cost? burnKcal is the learned daily burn
  // (or the formula estimate when there is none yet). Returns:
  //   status 'ok'      within the evidence-backed range
  //          'confirm' faster than that but within the hard limit: allowed once the user confirms
  //          'over'    past the hard limit: refused, with the nearest weight and date that work
  //          'floor'   the intake it needs is under the calorie floor: refused the same way
  //          'done'    already at or past the goal
  function phaseFeasibility(o) {
    var p = o.profile || {};
    var nowKg = o.nowKg != null ? o.nowKg : p.weightKg;
    var goalType = o.goalKg < nowKg ? 'cut' : 'gain';
    var weeks = daysBetweenISO(o.fromISO, o.endISO) / 7;
    if (!(weeks > 0)) return { status: 'past', goalType: goalType };
    if (Math.abs(o.goalKg - nowKg) < 0.05) return { status: 'done', goalType: goalType, rate: 0, weeks: round(weeks, 1) };
    var lim = phaseLimits(Object.assign({}, p, { weightKg: nowKg, goalType: goalType }));
    var rate = deadlineRate(nowKg, o.goalKg, o.fromISO, o.endISO);
    var floor = kcalFloor(p);
    var burn = o.burnKcal || 0;
    var perDay = rate * KCAL_PER_KG / 7;
    var intake = round(goalType === 'cut' ? burn - perDay : burn + perDay);
    // The fastest rate the floor allows (cuts only), and the fastest the limits allow.
    var floorRate = goalType === 'cut' && burn > 0 ? Math.max(0, (burn - floor) * 7 / KCAL_PER_KG) : Infinity;
    var maxRate = Math.min(lim.hardKg, floorRate);
    // Judged on the pace as it is shown (two decimals), so the screen never reads "0.83, faster than
    // the 0.83 limit" for a rate a hair over it.
    var shown = round(rate, 2);
    var status = (goalType === 'cut' && burn > 0 && intake < floor) ? 'floor'
      : shown > lim.hardKg + 1e-9 ? 'over' : shown > lim.okKg + 1e-9 ? 'confirm' : 'ok';
    var out = { status: status, goalType: goalType, rate: round(rate, 2), weeks: round(weeks, 1), pctBW: round(rate / nowKg * 100, 2),
      intakeKcal: intake, burnKcal: burn, floorKcal: floor, okKg: lim.okKg, hardKg: lim.hardKg, okPct: lim.okPct, hardPct: lim.hardPct };
    if (status === 'over' || status === 'floor') {
      var sign = goalType === 'cut' ? -1 : 1;
      out.reachableKg = round(nowKg + sign * maxRate * weeks, 1);
      out.earliestISO = maxRate > 0 ? shiftISOdays(o.fromISO, Math.ceil(Math.abs(o.goalKg - nowKg) / maxRate * 7)) : null;
      out.maxRate = round(maxRate, 2);
    }
    return out;
  }
  // Where the phase says you should be on a date: a straight line from the start weight to the
  // goal. Clamped to the phase's own dates.
  function phaseTargetOn(phase, iso) {
    if (!phase || !phase.start || !phase.end) return null;
    var total = daysBetweenISO(phase.start, phase.end);
    if (!(total > 0)) return phase.goalKg;
    var t = clamp(daysBetweenISO(phase.start, iso) / total, 0, 1);
    return round(phase.startKg + (phase.goalKg - phase.startKg) * t, 2);
  }
  // The rate for the next cycle of a deadline phase. Re-read from where the trend is today, so
  // falling behind asks for a little more and getting ahead asks for less, but it never jumps:
  // up by at most 0.1 kg/wk a check-in (one bad week must not double the deficit), down by at
  // most 0.2, and never past the limit the user accepted. Two signals override the deadline:
  //   brake   - main lifts falling: the rate comes DOWN 0.1 (about 150 kcal a day back)
  //   recover - two weeks of poor readiness: the rate is held, never raised
  // Returns { rate, required, capped, why } with why in 'brake'|'recover'|'capped'|'behind'|'ahead'|'steady'|'reached'.
  function phaseRateStep(o) {
    var prev = Math.abs(o.prevRate || 0);
    var cap = o.capKg || prev;
    var req = o.required;
    if (req == null) return { rate: prev, required: null, capped: false, why: 'steady' };
    if (req <= 0.001) return { rate: Math.min(prev, 0.25), required: 0, capped: false, why: 'reached' };
    var next = clamp(req, Math.max(0.1, prev - 0.2), prev + 0.1);
    var why = req > prev + 0.02 ? 'behind' : req < prev - 0.02 ? 'ahead' : 'steady';
    var capped = false;
    if (next > cap) { next = cap; capped = req > cap + 1e-9; if (capped) why = 'capped'; }
    if (o.recover && next > prev) { next = prev; why = 'recover'; }
    if (o.brake) { next = Math.max(0.1, Math.min(next, prev - 0.1)); why = 'brake'; }
    return { rate: round(next, 2), required: round(req, 2), capped: capped, why: why };
  }
  // Are the main lifts going backwards? Each lift's best estimated 1RM (Epley) over the last two
  // weeks against the two weeks before. "Main" is the five most-trained exercises in that month,
  // and only lifts done in BOTH halves count, so swapping an exercise is not read as a drop.
  // brake = two or more main lifts down more than 5%.
  function strengthTrend(logs, todayISO) {
    var recent = {}, prior = {}, sessions = {};
    (logs || []).forEach(function (l) {
      if (!l || !l.dateISO) return;
      var age = daysBetweenISO(l.dateISO, todayISO);
      if (age < 0 || age >= 28) return;
      var seen = {};
      (l.sets || []).forEach(function (s) {
        if (!s || !s.done || s.type === 'warmup' || !(s.weightKg > 0) || !(s.reps > 0) || s.reps > 20) return;
        var e1 = s.weightKg * (1 + s.reps / 30);
        var bag = age < 14 ? recent : prior;
        if (!(bag[s.exerciseId] >= e1)) bag[s.exerciseId] = e1;
        if (!seen[s.exerciseId]) { seen[s.exerciseId] = 1; sessions[s.exerciseId] = (sessions[s.exerciseId] || 0) + 1; }
      });
    });
    var main = Object.keys(sessions).filter(function (k) { return recent[k] && prior[k]; })
      .sort(function (a, b) { return sessions[b] - sessions[a]; }).slice(0, 5);
    var lifts = main.map(function (k) { return { exerciseId: k, changePct: round((recent[k] / prior[k] - 1) * 100, 1) }; });
    var drops = lifts.filter(function (x) { return x.changePct < -5; });
    return { lifts: lifts, drops: drops, brake: drops.length >= 2 };
  }
  // Readiness, asked at check-in during a phase: hunger, energy, sleep and gym, each 1-5 (5 good).
  // Poor = two or more at 2 or below. Recover when the last two check-ins were both poor.
  function readinessPoor(r) {
    if (!r) return false;
    var n = 0; ['hunger', 'energy', 'sleep', 'gym'].forEach(function (k) { if (r[k] != null && r[k] <= 2) n++; });
    return n >= 2;
  }
  function readinessRecover(checkins, current) {
    var withR = (checkins || []).filter(function (c) { return c && c.ready; });
    var last = withR[withR.length - 1];
    return !!(current && readinessPoor(current) && last && readinessPoor(last.ready));
  }

  var Engine = {
    KCAL_PER_KG: KCAL_PER_KG, KCAL_PER_STEP_PER_KG: KCAL_PER_STEP_PER_KG, KCAL_PER_GYM_SESSION_PER_KG: KCAL_PER_GYM_SESSION_PER_KG,
    weekPlanOn: weekPlanOn, plannedDaysBetween: plannedDaysBetween, planRate: planRate,
    planDayKcal: planDayKcal, planPausedOn: planPausedOn, planPauseEndedBefore: planPauseEndedBefore, planKcalDelta: planKcalDelta, planDayDelta: planDayDelta, planShapeOn: planShapeOn, planRecoveryOn: planRecoveryOn,
    upcomingPlanOn: upcomingPlanOn, weekPlanContext: weekPlanContext, planHomeEarly: planHomeEarly,
    recurringPlanHint: recurringPlanHint,
    linreg: linreg, theilSen: theilSen, liveExpenditure: liveExpenditure,
    mifflinBMR: mifflinBMR, tdeeBreakdown: tdeeBreakdown, tdeeFromProfile: tdeeFromProfile, burnPerKg: burnPerKg,
    goalDailyDelta: goalDailyDelta, rateGuidance: rateGuidance, fatFreeMassKg: fatFreeMassKg, proteinReferenceKg: proteinReferenceKg, proteinGrams: proteinGrams,
    defaultProteinPerKgLBM: defaultProteinPerKgLBM, DEFAULT_PROTEIN_G_PER_KG_LBM: DEFAULT_PROTEIN_G_PER_KG_LBM,
    proteinManualBounds: proteinManualBounds, proteinClause: proteinClause, proteinRecommendation: proteinRecommendation, proteinMode: proteinMode,
    proteinLeanAdj: proteinLeanAdj, proteinDeficitAdj: proteinDeficitAdj, proteinDeficitPct: proteinDeficitPct,
    PROTEIN_BASE_G_PER_KG_LBM: PROTEIN_BASE_G_PER_KG_LBM, PROTEIN_BAND_G_PER_KG_LBM: PROTEIN_BAND_G_PER_KG_LBM,
    PROTEIN_MANUAL_MIN_G_PER_KG_LBM: PROTEIN_MANUAL_MIN_G_PER_KG_LBM, PROTEIN_MANUAL_MAX_G_PER_KG_LBM: PROTEIN_MANUAL_MAX_G_PER_KG_LBM,
    KCAL_FLOOR: KCAL_FLOOR, KCAL_FLOOR_MALE: KCAL_FLOOR_MALE, kcalFloor: kcalFloor,
    macrosFromKcal: macrosFromKcal, computeInitialTargets: computeInitialTargets, fiberTarget: fiberTarget,
    fiberReserveKcal: fiberReserveKcal,
    cyclingDelta: cyclingDelta, cyclingWeek: cyclingWeek, cyclingKind: cyclingKind, cyclingLevel: cyclingLevel, highPctAt: highPctAt, lowCapAt: lowCapAt, lowSizeAt: lowSizeAt, cyclingKindOn: cyclingKindOn, cyclingOn: cyclingOn, cyclingHistoryTidy: cyclingHistoryTidy, targetOn: targetOn, cyclingDeltaOn: cyclingDeltaOn, cyclingSpread: cyclingSpread, carryover: carryover, carryoverDispersed: carryoverDispersed, applyKcalDelta: applyKcalDelta,
    composeDayTarget: composeDayTarget, checkInDecision: checkInDecision, cycleMeans: cycleMeans, matchedIntake: matchedIntake,
    weekdayRhythm: weekdayRhythm,
    isCompleteDay: isCompleteDay, updateExpenditure: updateExpenditure, expenditureAfterHold: expenditureAfterHold, expenditureAfterOffPlan: expenditureAfterOffPlan, detectPlateau: detectPlateau, menstrualPhase: menstrualPhase,
    trendSeries: trendSeries, TREND_ALPHA: TREND_ALPHA, readReliability: readReliability,
    bodyFatTrend: bodyFatTrend, bodyFatNow: bodyFatNow, bodyFatReadingDue: bodyFatReadingDue, BF_TREND_ALPHA: BF_TREND_ALPHA, estimateExpenditure: estimateExpenditure, weeklyAdjust: weeklyAdjust, earlyAdjust: earlyAdjust, round: round,
    avgStepsInRange: avgStepsInRange, stepsCoaching: stepsCoaching,
    meterCells: meterCells, foodKind: foodKind, foodTileTone: foodTileTone, edStamp: edStamp,
    needsFibre: needsFibre, clampFibre: clampFibre, pendingFibreIds: pendingFibreIds,
    cycleStripState: cycleStripState,
    photoUpdatable: photoUpdatable, priorEstimateBrief: priorEstimateBrief,
    isMenuForecast: isMenuForecast, settleKind: settleKind, settleWords: settleWords, settlePrompt: settlePrompt,
    platesMemory: platesMemory, plateFor: plateFor, samePlace: samePlace, dishKey: dishKey, copyableEntry: copyableEntry, rangeHit: rangeHit,
    ownRefs: ownRefs, ownCheck: ownCheck, estimateAudit: estimateAudit, estimateShare: estimateShare, estimateNote: estimateNote, aiGramsOk: aiGramsOk,
    foodNameTokens: nameTokens, sameFood: sameFood,
    phaseLimits: phaseLimits, deadlineRate: deadlineRate, phaseFeasibility: phaseFeasibility, phaseTargetOn: phaseTargetOn,
    phaseRateStep: phaseRateStep, strengthTrend: strengthTrend, readinessPoor: readinessPoor, readinessRecover: readinessRecover,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  root.Engine = Engine;
})(typeof window !== 'undefined' ? window : this);
