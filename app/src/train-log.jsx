/* ---- train log ---------------------------------------------------------------------------
 * the logbook: what a session, the Train page and the finish page are drawn from
 *
 * Design 51. A session is a page of a bodybuilder's logbook: one lift to a page, last week's
 * sets in pencil, today's in ink beside them, a note under them. Your dinosaur walks the top of
 * it while you rest, and there is one gold button, always in the same place.
 *
 * Nothing here keeps state a screen needs: SessionPlayer (train-session.jsx) owns the session.
 * Same scope as everything else (see app/src/manifest.json).
 * ------------------------------------------------------------------------------------- */

const LB_MINUS = 'M6 11h12v3h-12z', LB_PLUS = 'M6 11h12v3h-12zM10 6h4v13h-4z';
function LbSign({ plus }) {
  return <svg width="24" height="24" viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true" style={{ display: 'block' }}><path d={plus ? LB_PLUS : LB_MINUS} fill="currentColor" /></svg>;
}
const lbMany = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// A weight as it is written on a list: on a bodyweight lift it is what you added, or took off.
function lbLoad(kg, exId, spec, units, custom) {
  if (!isBodyweightLift(exId, custom)) return machineStr(kg, spec, units);
  return +kg > 0 ? 'BW+' + machineStr(kg, spec, units) : +kg < 0 ? 'BW−' + machineStr(-kg, spec, units) : 'BW';
}

// How long ago, the way you would say it over a page you are flipping back through.
function lbWhen(dateISO, todayISO) {
  const d = daysBetween(dateISO, todayISO);
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 5) return d + ' days ago';
  if (d < 11) return 'Last week';
  if (d < 60) return Math.round(d / 7) + ' weeks ago';
  return relativeDay(dateISO, todayISO);
}

/* The last few times this lift was done before a day, newest first: { dateISO, sets, note }. A day
   that has the lift twice keeps to the same line of the plan where the log says which it was. */
function lbPages(logs, exId, itemId, beforeISO, notId, n) {
  return (logs || []).filter(l => l.id !== notId && l.dateISO < beforeISO)
    .slice().sort((a, b) => (a.dateISO < b.dateISO ? 1 : -1))
    .map(l => {
      const did = (l.sets || []).filter(s => s.exerciseId === exId && s.done && (!s.type || s.type === 'work'));
      const line = itemId ? did.filter(s => s.itemId === itemId) : [];
      return did.length ? { dateISO: l.dateISO, sets: line.length ? line : did, note: ((l.exerciseNotes || {})[exId] || '').trim() } : null;
    }).filter(Boolean).slice(0, n || 3);
}

/* The number of reps already on the line when you reach it: this set last time, moved by how today's last
   set went against its own last time. With no last time, one fewer than the set before. Within the range
   unless you are already past it. */
function lbLikely(done, last, kg, target) {
  const lo = (target && +target.repLow) || 8, hi = (target && +target.repHigh) || Math.max(lo, 12);
  const at = (s) => {
    const w = +s.weightKg || 0, r = +s.reps || 0;
    return w > 0 && kg > 0 ? (w * (1 + r / 30) / kg - 1) * 30 : r;
  };
  const was = done && done.lastTime && +done.lastTime.reps > 0 ? done.lastTime : null;
  const r = done && last && was ? at(last) + at(done) - at(was) : done ? at(done) - 1 : last ? at(last) : (lo + hi) / 2;
  const top = last && +last.reps >= hi && (!done || was) ? +last.reps + 1 : hi;
  return Math.max(lo, Math.min(top, Math.round(r)));
}

/* ---- the stage -----------------------------------------------------------------------------------
   Your own dinosaur, at a whole number of pixels. It walks the rest: a stroll every eight seconds,
   timed to reach the flag as the clock runs out. It never lifts. */
const LB_POSE = { blink: 1.7, idle: BUDDY_IDLE_FPS, move: 6.7, cheer: 6.7, shake: 5, jump: 6.7, wake: 4, talk: 3.3 };
function LogBuddy({ buddy, pose, px }) {
  const b = buddy || {}, egg = b.hatched === false, species = b.species || 'doux';
  let palette = b.palette || 'female';
  if (!spriteHasAnim(palette, species, 'base', 'idle')) palette = 'female';
  const calm = prefersReducedMotion();
  const anim = egg ? 'move' : calm ? 'idle' : spriteHasAnim(palette, species, 'base', pose) ? pose : 'idle';
  return (
    <div style={{ height: 21 * px, overflow: 'hidden' }}>
      <SpriteSheet key={anim} palette={palette} species={species} group={egg ? 'egg' : 'base'} anim={anim} px={px} fps={egg ? 2 : LB_POSE[anim]} />
    </div>
  );
}
// Pixel confetti, once, inside the stage: where each bit falls, when, and its colour.
const LB_BITS = [4, 11, 19, 26, 33, 41, 48, 55, 62, 69, 76, 83, 90, 96].map((x, i) => ({ x: x, at: (i * 5) % 9 / 10, c: ['#fffdf7', '#5B4FA6', '#1F6153', '#241f2e'][i % 4] }));
function LogStage({ buddy, says, tip, rest, done, kind, best }) {
  const W = Math.min(460, (typeof window !== 'undefined' && window.innerWidth) || 390);
  const tall = (typeof window !== 'undefined' && window.innerHeight) || 844;
  const tiny = kind === 'play' && tall < 620, px = tall < 740 || W < 360 ? 4 : 5;
  const left = rest ? rest.left : 0, total = rest ? rest.total : 1, age = rest ? rest.total - rest.left : 0;
  const resting = !!rest && left > 0, go = !!rest && left <= 0, soon = resting && left <= 10, green = go || soon;
  const H = tiny ? 110 : kind === 'play' ? 65 + 21 * px : 45 + 21 * px + (W < 360 ? 18 : 0);
  // The walk.
  const end = Math.floor((W - 31 * px) / px) * px, a = Math.max(0, age - 5), legs = Math.max(1, Math.floor((total - 15) / 8));
  const along = Math.min(1, (Math.floor(a / 8) + Math.min(1, (a % 8 + 1) / 2)) / legs);
  const egg = !!(buddy && buddy.hatched === false), strolling = resting && !egg && age >= 5 && a % 8 < 2 && along < 1;
  const x = !rest ? 3 * px : egg ? px : green ? end : px + Math.round(along * (end - px) / px) * px;
  const fresh = resting && age < 5, pose = kind === 'home' ? 'talk' : done ? 'cheer' : !rest ? 'blink' : go ? 'jump' : soon ? 'wake'
    : fresh && rest.tone === 'up' ? 'cheer' : fresh && rest.tone === 'short' ? 'shake' : strolling ? 'move' : 'blink';
  const calm = prefersReducedMotion();
  // A new best is the one thing that turns the stage gold.
  if (best) return (
    <div className="lb-stage best" style={{ height: H }} role="status">
      {!calm && <div className="lb-bits" aria-hidden="true">{LB_BITS.map((b, i) => <i key={i} style={{ left: b.x + '%', background: b.c, animationDelay: b.at + 's' }} />)}</div>}
      <div style={{ position: 'absolute', left: 16, right: tiny ? 16 : 26 * px, top: tiny ? 8 : 14 }}>
        <div className="lb-clock" style={{ fontSize: W < 360 || tiny ? 24 : 30, lineHeight: '34px' }}>NEW BEST</div>
        <div className="lb-clock" style={{ fontSize: W < 360 || tiny ? 24 : 34, lineHeight: '42px' }}>{best.set}</div>
        <div style={{ fontSize: 15, lineHeight: '19px', fontWeight: 600, marginTop: 4 }}>{best.why}</div>
      </div>
      {!tiny && <div aria-hidden="true" style={{ position: 'absolute', right: px, bottom: 5, width: 24 * px }}><LogBuddy buddy={buddy} pose="cheer" px={px} /></div>}
      <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 5, background: '#241f2e' }} />
    </div>
  );
  const sayLeft = tiny ? 16 : 30 * px, long = String(says || '').length > 62;
  const clock = tiny || W < 360 ? 56 : 72;
  return (
    <div className={'lb-stage' + (green ? ' go' : '')} style={kind === 'home' ? { minHeight: H, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' } : { height: H }}>
      {rest && !tiny && <svg width={6 * px} height={14 * px} viewBox="0 0 6 14" shapeRendering="crispEdges" aria-hidden="true" style={{ position: 'absolute', right: 2 * px, bottom: 5 }}>
        <path d="M5 0h1v14h-1z" fill="currentColor" /><path d="M0 1h5v4h-5z" fill={green ? '#F0B429' : 'var(--lb-go)'} /></svg>}
      {!tiny && <div aria-hidden="true" style={{ position: 'absolute', left: x, bottom: 5, width: 24 * px, transition: calm ? 'none' : 'left 1s linear' }}><LogBuddy buddy={buddy} pose={pose} px={px} /></div>}
      {(done || pose === 'cheer') && !tiny && <svg width="160" height="45" viewBox="0 0 32 9" shapeRendering="crispEdges" aria-hidden="true" style={{ position: 'absolute', left: done ? 0 : x + 20 * px, bottom: done ? 10 + 17 * px : 5 + 6 * px }}><path d="M5 4h1v1h1v1h-1v1h-1v-1h-1v-1h1zM16 1h1v1h1v1h-1v1h-1v-1h-1v-1h1zM10 1h1v1h-1zM19 7h1v1h-1z" fill="#F0B429" /></svg>}
      {!rest && !done && says && (
        <div className="lb-say" style={Object.assign(kind === 'home'
          // On Train's page the stage grows to hold what is said: at a fixed height four lines ran up behind the bar.
          ? { position: 'relative', right: 'auto', margin: '12px 16px ' + (10 * px + 5) + 'px ' + sayLeft + 'px' }
          : { left: sayLeft, bottom: tiny ? 22 : 10 * px + 5 }, long ? { fontSize: 14, lineHeight: '19px' } : null)}>
          {!tiny && <svg width="12" height="16" viewBox="0 0 6 8" shapeRendering="crispEdges" aria-hidden="true" style={{ position: 'absolute', left: -12, bottom: 24 }}><path d="M5 0h1v8h-1v-1h-1v-1h-1v-1h-1v-1h-1v-1h1v-1h2v-1h1z" fill="var(--lb-frame)" /><path d="M5 2h1v4h-1v-1h-1v-1h-1v-1h2z" fill="var(--lb-paper)" /></svg>}
          <span aria-live="polite">{says}</span>
          {tip && !long && !tiny && (px > 4 || String(says).length <= 22) && <small>{tip}</small>}
        </div>
      )}
      {rest && (
        <div style={{ position: 'absolute', left: 16, right: 12, top: 0, display: 'flex', alignItems: 'flex-start', gap: 14 }}>
          <span role="timer" className="lb-clock" style={{ fontSize: clock, lineHeight: '72px' }}>{go ? 'GO' : fmtClock(left)}</span>
          <span aria-live={go || rest.told ? 'polite' : 'off'} style={{ paddingTop: 15, minWidth: 0, flex: 1, fontSize: 16, lineHeight: '22px', fontWeight: 600 }}>{go ? rest.next : soon ? 'Get ready' : rest.said}</span>
          <span className="sr-only" aria-live="assertive">{go ? 'Rest over' : ''}</span>
        </div>
      )}
      {done && (
        <div style={{ position: 'absolute', left: 34 * px, right: 12, bottom: 24 }}>
          <div className="lb-clock" style={{ fontSize: 72, lineHeight: '66px' }}>{done.n}</div>
          <div style={{ fontSize: 16, lineHeight: '21px', fontWeight: 600 }}>{done.text}</div>
        </div>
      )}
      <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 5, background: resting ? 'var(--lb-track)' : 'var(--lb-frame)' }}>
        {resting && <span style={{ display: 'block', height: 5, width: Math.min(100, Math.max(0, (1 - left / total) * 100)) + '%', background: green ? 'var(--lb-frame)' : 'var(--lb-ink)', transition: calm ? 'none' : 'width 1s linear' }} />}
      </div>
    </div>
  );
}

// The lifts of the session as numbered tabs, each filling as its sets go in.
function LiftTabs({ tabs, onPick }) {
  const ref = useRef(null);
  const at = tabs.findIndex(t => t.on);
  useEffect(() => {
    const el = ref.current, b = el && el.children[at];
    if (b) el.scrollLeft = b.offsetLeft - (el.clientWidth - b.offsetWidth) / 2;
  }, [at, tabs.length]);
  return (
    <div className="lb-tabs" role="tablist" aria-label="Lifts in this session" ref={ref}>
      {tabs.map((t, i) => (
        <button key={t.key} type="button" role="tab" aria-selected={t.on} onClick={() => onPick(i)} className={(t.on ? 'on' : t.full ? 'full' : '') + (t.join ? ' join' : '')}
          aria-label={t.name + ', lift ' + (i + 1) + ', ' + t.did + ' of ' + lbMany(t.of, 'set') + ' done' + (t.pair ? ', paired' : '')}>
          <span>{i + 1}</span><i><i style={{ width: Math.min(100, Math.round(100 * t.did / Math.max(1, t.of))) + '%' }} /></i>
        </button>
      ))}
    </div>
  );
}

// Reps to tap, when you would rather jump than step: one long strip, resting on the likely number.
function RepStrip({ at, lo, hi, onPick }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; if (el) el.scrollLeft = (at - 1) * 64 + 32 - el.clientWidth / 2; }, []);
  return (
    <div className="lb-strip" ref={ref} role="group" aria-label="Reps you got">
      {Array.from({ length: 50 }, (_, i) => i + 1).map(n => (
        <button key={n} type="button" className={'num' + (n === at ? ' on' : n >= lo && n <= hi ? ' in' : '')} aria-label={lbMany(n, 'rep')} onClick={() => onPick(n)}>{n}</button>
      ))}
    </div>
  );
}

// One lift on a list: its number or a tick, its name, and what was written, the weight again wherever it
// changed. Used by every list.
function LogRow({ no, full, name, plan, reps, on, onClick, label, tall }) {
  const inside = (
    <>
      <span className="lb-no">{full ? <Icon.check width="20" style={{ color: 'var(--lb-ink)' }} /> : no}</span>
      <span className="lb-rowname" style={{ fontWeight: on ? 700 : 500 }}>{name}</span>
      <span className="lb-wrote">{plan}{(reps || []).map((r, i, all) => <React.Fragment key={i}>{i > 0 && r.kg != null && r.kg !== all[i - 1].kg && <span className="then">{r.kg} ×</span>}<span className="num" style={{ color: r.up ? 'var(--good-ink)' : 'var(--lb-ink)' }}>{r.n}</span></React.Fragment>)}</span>
    </>
  );
  const cls = 'lb-row' + (on ? ' on' : '') + (tall ? ' tall' : '');
  return onClick ? <button type="button" className={cls} onClick={onClick} aria-label={label}>{inside}</button> : <div className={cls}>{inside}</div>;
}

/* ---- the weight ----------------------------------------------------------------------------------
   One number, a notch either side, and how this machine goes up. Everything is in the MACHINE's own
   units; the player converts. What you type is handed over when you leave the box or the sheet. */
const LB_STEPS = { kg: [1, 1.25, 2, 2.5, 5], lb: [2.5, 5, 10, 15], pin: [] };
function WeightSheet({ value, prefix, unitWord, spec, next, down, up, where, guess, bodyweight, onSet, onSpec, onRelabel, onClose }) {
  const [text, setText] = useState(null), [other, setOther] = useState(null);
  const typed = useRef(null); typed.current = text;
  const commit = () => {
    const raw = String(typed.current == null ? '' : typed.current).replace(',', '.').trim();
    typed.current = null; setText(null);
    const v = +raw;
    if (raw !== '' && isFinite(v) && Math.abs(v) < 1000 && (v > 0 || bodyweight)) onSet(Math.round(v * 100) / 100);
  };
  const close = () => { commit(); onClose(); };
  const steps = LB_STEPS[spec.unit], own = steps.indexOf(spec.step) < 0;
  const saveOther = () => {
    const v = +String(other == null ? '' : other).replace(',', '.');
    setOther(null);
    if (v > 0 && v <= 50) onSpec({ step: Math.round(v * 100) / 100 });
  };
  const shown = text != null ? text : String(value || (bodyweight ? 0 : ''));
  return (
    <Sheet title={bodyweight ? 'Weight added' : 'Weight'} onClose={close}>
      <div>
        <div className="flex items-center gap-2">
          <button type="button" className="lb-notch" disabled={down == null} aria-label={'Down to ' + down} onClick={() => { typed.current = null; setText(null); onSet(down); }}><LbSign /></button>
          <label className="lb-weigh">
            <input className="num" type="text" inputMode={bodyweight ? 'text' : 'decimal'} enterKeyHint="done" aria-label={'Weight in ' + unitWord} value={shown} placeholder="0"
              onFocus={e => { setText(shown); const el = e.target; setTimeout(() => { try { el.select(); } catch (_) {} }, 0); }}
              onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') close(); }} />
            <span>{unitWord}</span>
          </label>
          <button type="button" className="lb-notch" aria-label={'Up to ' + up} onClick={() => { typed.current = null; setText(null); onSet(up); }}><LbSign plus /></button>
        </div>
        <p className="text-[15px] mt-2.5" style={{ color: 'var(--muted)', minHeight: 22 }} aria-live="polite">{bodyweight ? 'On top of your own weight. A minus takes some off.' : next}</p>
      </div>
      {spec.unit !== 'pin' && (
        <div>
          <div className="text-[15px] mb-2" style={{ fontWeight: 600 }}>Goes up in</div>
          <div className="flex gap-2">
            <div className="flex-1 min-w-0"><Seg value={own ? null : spec.step} onChange={v => onSpec({ step: v })} options={steps.map(v => ({ v: v, l: String(v) }))} /></div>
            <input type="text" inputMode="decimal" aria-label="Another jump" placeholder="Other" className="lb-other" value={other != null ? other : own ? String(spec.step) : ''}
              onChange={e => setOther(e.target.value)} onBlur={saveOther} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          </div>
        </div>
      )}
      {!bodyweight && (
        <div>
          <div className="text-[15px] mb-2" style={{ fontWeight: 600 }}>The machine reads in</div>
          <Seg value={spec.unit} onChange={u => u !== spec.unit && onSpec({ unit: u, step: u === 'kg' ? 2.5 : u === 'lb' ? 10 : 1, perSide: false })} options={[{ v: 'kg', l: 'kg' }, { v: 'lb', l: 'lb' }, { v: 'pin', l: 'Pin number' }]} />
          {spec.unit !== 'pin' && <div className="mt-2"><RowToggle label="I count one side only" on={!!spec.perSide} onClick={() => onSpec({ perSide: !spec.perSide })} /></div>}
        </div>
      )}
      {guess && <button type="button" className="tl-link text-left" style={{ paddingLeft: 0 }} onClick={() => onRelabel(guess)}>Your old numbers look like {guess === 'lb' ? 'pounds' : 'pin numbers'}. Relabel them</button>}
      <p className="text-[14px]" style={{ color: 'var(--muted)' }}>Remembered for this {where ? 'machine at ' + where : 'lift'}.</p>
    </Sheet>
  );
}

// A line you write on: saved when you leave it or close what it is in, not on every letter.
function KeepInput({ value, onSave, ...rest }) {
  const [text, setText] = useState(value || '');
  const now = useRef(null); now.current = { text, value: value || '', onSave };
  const save = () => { const n = now.current; if (n.text.trim() !== n.value.trim()) n.onSave(n.text.trim()); };
  useEffect(() => () => save(), []);
  return <input type="text" enterKeyHint="done" value={text} onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} {...rest} />;
}

// One question when a lift ends, three answers. It sets next time's page and nothing else.
function EffortAsk({ onPick }) {
  return (
    <div className="lb-effort" role="group" aria-label="Reps you had left">
      {[['None', 0], ['1 or 2', 1], ['3 or more', 3]].map(([l, v]) => <button key={v} type="button" onClick={() => onPick(v)}>{l}</button>)}
    </div>
  );
}
