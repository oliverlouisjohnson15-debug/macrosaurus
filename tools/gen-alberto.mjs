#!/usr/bin/env node
/* Turn Alberto Nuñez's Upper/Lower programme into the four templates the app ships.
 *
 * SOURCE. tests/fixtures/alberto-nunez-upper-lower.json, a compact read of the programme's own data
 * on Boostcamp (week 1 of each of the four variations; weeks 1-14 are identical in the source, which
 * the extraction checked set by set). tests/programme-variants.test.js holds the shipped templates
 * to that file line by line, so a hand edit to training.js that drifts from the source fails.
 *
 * WHAT IS HIS AND WHAT IS OURS (the house rule, see the comment above `bb5` in app/training.js).
 * His: every movement, its order, the working sets, the rep range, the effort (RPE, read as reps in
 * reserve), the notes and his named alternatives. Ours: rest, warm-up counts, weekdays (from his
 * Mon/Tue/Thu/Fri), our further substitutions, and a rep range for the one line he writes as
 * "reps to failure" with none (the sissy squat), which says so in its note.
 *
 *   node tools/gen-alberto.mjs > /tmp/an4.js     then paste over the an4 entries in PROGRAMMES
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../tests/fixtures/alberto-nunez-upper-lower.json', import.meta.url));
const src = JSON.parse(readFileSync(SRC, 'utf8'));

// The author's name for a movement -> the library's, with our substitutions after his own.
// size: 'big' (3 min, warm-ups), 'mid' (2 min), 'iso' (90 s, one warm-up set).
export const MAP = {
  'Seated Front Raise (Dumbbell)': { id: 'db_front_raise', size: 'iso', alts: ['machine_front_raise'] },
  'Seated Front Raise (Cable)': { id: 'cable_front_raise' },
  'Seated Anterior Delt Press': { id: 'db_ohp', size: 'big', alts: ['seated_bb_ohp', 'machine_ohp', 'seated_machine_press'] },
  'Standing Lateral Raise (Cable)': { id: 'cable_lateral', size: 'iso', alts: ['db_lateral', 'machine_lateral'] },
  'Standing Overhead Tricep Extension (Cable)': { id: 'overhead_ext_cable', size: 'iso', alts: ['overhead_ext_db', 'machine_overhead_extension'] },
  'Prone Rear Delt Fly (Dumbbell)': { id: 'lying_reverse_dumbbell_fly', size: 'iso', alts: ['cable_rear_fly', 'machine_rear_delt'] },
  'Prone Rear Delt Row (Cable)': { id: 'cable_row_wide', size: 'mid', alts: ['machine_row__wide'] },
  'Prone Rear Delt Row (Dumbbell)': { id: 'chest_supported_row__wide' },
  'Standing Bicep Curl (Cable)': { id: 'cable_curl', size: 'iso', alts: ['bayesian_curl', 'db_curl'] },
  'Glute Bridge (Barbell)': { id: 'bb_glute_bridge', size: 'mid', alts: ['hip_thrust', 'machine_hip_thrust', 'glute_bridge'] },
  'Romanian Deadlift (Barbell)': { id: 'rdl', size: 'big', alts: ['db_rdl', 'smith_rdl'] },
  'Hip Dominant Leg Press': { id: 'leg_press_wide', size: 'big', alts: ['leg_press', 'hack_squat__wide'] },
  'Seated Leg Curl': { id: 'seated_leg_curl', size: 'iso', alts: [] },
  'Lying Hamstring Curl': { id: 'lying_leg_curl' },
  'Seated Calf Raise': { id: 'seated_calf', size: 'iso', alts: ['smith_seated_calf', 'seated_dumbbell_calf'] },
  'Bench Press (Dumbbell)': { id: 'db_bench', size: 'big', alts: ['machine_press', 'bb_bench'] },
  'Lat Dominant Row (Cable)': { id: 'seated_cable_row', size: 'big', alts: ['machine_row', 'db_row'] },
  'Incline Bench Press (Dumbbell)': { id: 'db_incline', size: 'big', alts: ['machine_incline', 'smith_machine_incline_press'] },
  'Neutral Grip Lat Pulldown': { id: 'pulldown_neutral', size: 'big', alts: ['close_grip_lat_pulldown', 'machine_pulldown'] },
  'Tricep Extension (Cable)': { id: 'overhead_ext_cable', size: 'iso', alts: ['triceps_pressdown', 'overhead_ext_db'] },
  'Hammer Curl (Cable)': { id: 'rope_hammer', size: 'iso', alts: ['hammer_curl', 'machine_hammer_curl'] },
  'Quad Dominant Leg Press': { id: 'leg_press_narrow', size: 'big', alts: [] },
  'Hack Squat': { id: 'hack_squat' },
  'Leg Extension': { id: 'leg_extension', size: 'iso', alts: ['leg_ext_single', 'reverse_nordic'] },
  'Sissy Squat': { id: 'sissy_squat', size: 'mid', alts: ['leg_extension', 'reverse_nordic'] },
  'Standing Lateral Raise (Dumbbell)': { id: 'db_lateral', size: 'iso', alts: ['cable_lateral', 'machine_lateral'] },
  'Straight Leg Calf Raise': { id: 'standing_calf', size: 'iso', alts: ['leg_press_calf', 'smith_calf'] },
  'Abs Crunch (Cable)': { id: 'kneeling_cable_crunch', size: 'iso', alts: ['machine_crunch', 'cable_crunch'] },
  'Standing Chest Fly (Cable)': { id: 'cable_fly', size: 'iso', alts: ['machine_fly', 'pec_deck'] },
  'Quad Dominant Split Squat': { id: 'split_squat', size: 'mid', alts: ['bulgarian', 'smith_split_squat'] },
  'Glute Medius Kickback (Cable)': { id: 'cable_kickback', size: 'iso', alts: ['machine_glute_kickback', 'hip_abduction'] },
};
const REST = { big: 180, mid: 120, iso: 90 };

// RPE 10 is no reps left; a range "7-10" is the first set at the low end and the last set at the top.
export function effort(rpe) {
  if (Array.isArray(rpe)) return { rir: 10 - rpe[0], rirLast: 10 - rpe[1] };
  return { rir: 10 - rpe, rirLast: 10 - rpe };
}
// What each of his four sessions is for, read off the movement only that session has.
export function focusOf(day) {
  const has = (n) => day.exercises.some(e => e.name === n);
  if (has('Seated Anterior Delt Press')) return 'Delts & arms';
  if (has('Bench Press (Dumbbell)')) return 'Chest & back';
  if (has('Glute Bridge (Barbell)')) return 'Glutes & hams';
  if (has('Quad Dominant Leg Press')) return 'Quads';
  throw new Error('a session with no known focus: ' + day.name);
}
// His days are Mon, Tue, Thu, then Fri or Sat; ours are Monday-first, so 0, 1, 3, 4.
const DOW = [0, 1, 3, 4];

// His notes are written in Title Case ("1 Second Hold In Stretched Position"); the words are his,
// the capitals are put back to a sentence so they read like every other note in the app.
export function sentence(s) {
  return s.trim().replace(/\s*\.?\s*$/, '.').toLowerCase()
    .replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

export function line(e, first) {
  const m = MAP[e.name];
  if (!m || !m.size) throw new Error('no mapping for ' + e.name);
  const own = e.alternatives.map(a => { if (!MAP[a]) throw new Error('no mapping for ' + a); return MAP[a].id; });
  const alts = [...new Set(own.concat(m.alts))].filter(a => a !== m.id).slice(0, 3);
  const failure = e.repsType === 'reps_max';
  const out = {
    exerciseId: m.id,
    target: Object.assign({ sets: e.sets, repLow: failure ? 8 : e.repLow, repHigh: failure ? 15 : e.repHigh }, effort(e.rpe), { restSec: REST[m.size] }),
    alts: alts,
    warmups: m.size === 'iso' ? 1 : first ? 3 : 2,
    planNote: (e.notes ? sentence(e.notes) : '') + (failure ? (e.notes ? ' ' : '') + 'Written as reps to failure; the 8-15 range is ours, as a guide.' : ''),
    sourceName: e.name,
  };
  if (!out.planNote) delete out.planNote;
  return out;
}

export function template(v) {
  return v.days.map((d, di) => ({
    name: d.name, focus: focusOf(d), kind: /upper/i.test(d.name) ? 'upper' : 'lower', dayOfWeek: DOW[di],
    exercises: d.exercises.map((e, i) => line(e, i === 0 || (i === 1 && MAP[d.exercises[0].name].size === 'iso'))),
  }));
}

const VARIANTS = {
  'Arms and Delts Dominant': 'an4_arms',
  'Chest and Back Dominant': 'an4_chest',
  'Quad Dominant': 'an4_quad',
  'Glute-Ham Dominant': 'an4_glute',
};
export function templates() {
  const out = {};
  src.variations.forEach(v => { out[VARIANTS[v.name]] = template(v); });
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const all = templates();
  for (const [key, tpl] of Object.entries(all)) {
    console.log('// ' + key);
    console.log('    template: [');
    tpl.forEach(d => console.log('    ' + JSON.stringify(d) + ','));
    console.log('  ] },');
  }
}
