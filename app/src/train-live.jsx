/* ---- train live -------------------------------------------------------------------------
 * the parts the Train screens are drawn from: a session as its sets
 *
 * Design 50. A session is drawn as ITSELF everywhere: one column per lift, one block per set. The
 * same picture is the hero on Train home, the map of the block, the progress of a live session, the
 * send-off, and a programme in the gallery, so it only has to be learned once.
 *
 *   purple  a set done          green   a set that beat last time
 *   outline a set to come       dashed  an optional set
 *
 * No state lives here that a screen needs: SessionPlayer (train-session.jsx) owns the session, and
 * these draw it. Same scope as everything else (see app/src/manifest.json).
 * ------------------------------------------------------------------------------------- */

/* The state of one set, as the picture draws it. `lo` is the bottom of the range it was asked for: more
   weight for fewer reps than the plan wants is not a better set, so it is never drawn as one, and the
   page cannot say "short, so go lighter" beside a green arrow. */
function setState(s, lo) {
  if (!s.done) return s.optional ? 'opt' : 'todo';
  const c = vsLastTime(s, String);
  if (lo > 0 && s.lastTime && (+s.weightKg || 0) > (+s.lastTime.weightKg || 0) + 0.01 && (+s.reps || 0) < lo) return 'done';
  return (s.pr && s.lastTime) || (c && c.tone === 'ahead') ? 'up' : 'done';
}
const SET_FILL = { done: 'var(--set-done)', up: 'var(--set-up)', todo: 'transparent', opt: 'transparent', now: 'var(--card)' };

// One word for what a lift trains, short enough to stand under its column.
const MUSCLE_WORD = { ch: 'Chest', fd: 'Delts', sd: 'Delts', rd: 'Delts', lt: 'Lats', ub: 'Back', lb: 'Back', bi: 'Biceps', tr: 'Triceps',
  fa: 'Grip', ab: 'Abs', ob: 'Abs', qu: 'Quads', ha: 'Hams', gl: 'Glutes', ad: 'Thighs', ca: 'Calves' };
function liftWord(exId, custom) {
  const ex = Training.byId(exId, custom);
  return (ex && MUSCLE_WORD[(ex.primary || [])[0]]) || '';
}

/* One column per lift. `cols` is [{ key, name, sets: [state], on, now, join }]: `now` is the set you
   are about to do, `join` draws the bar under two paired lifts through to its partner. The height is
   fixed, so a lift with six sets gets thinner blocks rather than a taller session. */
function SetStack({ cols, onPick, tone, block, area, still }) {
  const room = area || 80;
  // A column says what it trains where a word fits, and its place in the session where one doesn't.
  const wide = ((typeof window !== 'undefined' && window.innerWidth) || 390) - 40 >= cols.length * 43;
  const words = wide && cols.every(c => c.word);
  return (
    <div className="tl-stack" role={onPick ? 'group' : undefined} aria-label={onPick ? 'Lifts in this session' : undefined} style={{ '--tl-area': room + 'px' }}>
      {cols.map((c, i) => {
        const n = Math.max(1, c.sets.length);
        const h = Math.min(block || 15, Math.floor((room - 3 * (n - 1)) / n));
        const body = (
          <>
            {c.sets.map((st, k) => ({ st, k })).reverse().map(({ st, k }) => {
              const now = c.now === k;
              const fill = now && (st === 'todo' || st === 'opt') ? SET_FILL.now : SET_FILL[st];
              const solid = st === 'done' || st === 'up';
              return <i key={k} data-set={st} style={{ height: h, background: fill,
                borderColor: now ? 'var(--text)' : solid ? fill : tone === 'today' ? 'var(--text)' : 'var(--set-line)',
                borderStyle: st === 'opt' && !now ? 'dashed' : 'solid' }} />;
            })}
            {!still && <small style={c.on ? { color: 'var(--text)', fontWeight: 700 } : null}>{words ? c.word : i + 1}</small>}
            {!still && <b className={c.join ? 'join' : ''} style={{ background: c.on ? 'var(--text)' : c.join || c.joined ? 'var(--set-line)' : 'transparent' }} />}
          </>
        );
        if (!onPick) return <span key={c.key || i} className="tl-col">{body}</span>;
        const did = c.sets.filter(s => s === 'done' || s === 'up').length;
        const of = c.sets.filter(s => s !== 'opt').length;
        return (
          <button key={c.key || i} type="button" className="tl-col" aria-pressed={!!c.on} onClick={() => onPick(i)}
            aria-label={c.name + ', ' + (did ? did + ' of ' + Math.max(of, did) + ' sets done' : of + (of === 1 ? ' set' : ' sets')) + (c.join || c.joined ? ', paired' : '')}>{body}</button>
        );
      })}
    </div>
  );
}

/* The same picture at 40 by 25, for a day on the block map or in a programme's week. `cols` is a list
   of columns, each a list of set states; returns one path per colour so a cell is a handful of nodes
   however long the session is. */
function glyphPaths(cols) {
  const out = {};
  const n = cols.length;
  if (!n) return out;
  const b = n > 8 ? 3 : 4, pitch = b + 1;
  const show = cols.slice(0, Math.floor(41 / pitch));
  const x0 = Math.floor((40 - (show.length * pitch - 1)) / 2);
  show.forEach((sets, i) => sets.slice(0, 5).forEach((st, s) => {
    out[st] = (out[st] || '') + 'M' + (x0 + i * pitch) + ' ' + (20 - s * pitch) + 'h' + b + 'v' + b + 'h-' + b + 'z';
  }));
  return out;
}
function SessionGlyph({ cols, rest, fill, w = 40 }) {
  const p = rest ? {} : glyphPaths(cols || []);
  return (
    <svg width={w} height={Math.round(w * 25 / 40)} viewBox="0 0 40 25" shapeRendering="crispEdges" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      {rest && <path d="M18 11h4v4h-4z" fill="var(--set-todo)" />}
      {Object.keys(p).map(k => <path key={k} d={p[k]} fill={fill || (k === 'done' ? 'var(--set-done)' : k === 'up' ? 'var(--set-up)' : k === 'next' ? 'var(--text)' : 'var(--set-todo)')} />)}
    </svg>
  );
}
// A planned session as glyph columns; `state` is what every set of it is ('todo', 'next').
function planCols(items, state) {
  return (items || []).map(it => Array.from({ length: Math.max(1, (it.target && it.target.sets) || 1) }, () => state || 'todo'));
}
// A logged session as the picture draws it: what was done, green where it beat the time before.
function logCols(log, before, items) {
  const order = [], by = {};
  (log.sets || []).forEach(s => {
    if ((s.type || 'work') === 'warmup') return;
    const k = s.itemId || s.exerciseId;
    if (!by[k]) { by[k] = []; order.push(k); }
    by[k].push(s);
  });
  return order.map(k => {
    const ex = by[k][0].exerciseId;
    const last = before ? before(ex, log) : [];
    return by[k].filter(s => s.done || !s.optional).map((s, i) => (!s.done ? 'todo'
      : setState(Object.assign({}, s, { lastTime: s.lastTime || last[i] || last[last.length - 1] || null }))));
  }).filter(c => c.length);
}

/* ---- the weight ---------------------------------------------------------------------------------
   One number you can read from the bench, three ways to change it: a step each side, a ruler to drag,
   and the number itself to type. Everything here is in the MACHINE's own units (a pound stack, a pin,
   plates on one side); the player converts. The drag is held locally and handed over when you let go,
   so sliding through ten weights writes one. */
function WeightDial({ value, step, last, unit, prefix, floor, onSet, onEditing }) {
  const [drag, setDrag] = useState(null);      // the value under the finger
  const [text, setText] = useState(null);      // the number being typed
  const from = useRef(null);
  const v = drag != null ? drag : value;
  const st = step > 0 ? step : 1;
  const tidy = (x) => Math.round(Math.max(floor == null ? 0 : floor, x) * 100) / 100;
  const show = (x) => String(Math.round(Math.abs(x) * 100) / 100);
  const PX = 14;
  const move = (e) => {
    if (!from.current) return;
    from.current.now = tidy(from.current.v - Math.round((e.clientX - from.current.x) / PX) * st);
    setDrag(from.current.now);
  };
  const end = () => {
    const f = from.current; from.current = null; setDrag(null);
    if (f && f.now != null && f.now !== f.v) onSet(f.now);
  };
  const commit = () => {
    const raw = String(text == null ? '' : text).replace(',', '.').trim();
    setText(null); onEditing && onEditing(false);
    if (raw === '' || !isFinite(+raw)) return;
    const n = tidy((prefix === '−' ? -1 : 1) * +raw);
    if (n !== value) onSet(n);
  };
  const ticks = [];
  for (let i = -14; i <= 14; i++) {
    const at = Math.round((v + i * st) * 100) / 100;
    if (at < (floor == null ? 0 : floor)) continue;
    const isLast = last != null && Math.abs(at - last) < st / 100;
    const big = Math.round(at / st) % 4 === 0;
    const near = last != null && Math.abs(at - last) < st * 4.5;
    ticks.push({ i, at, isLast, big, label: isLast ? 'last ' + show(at) : big && !near ? show(at) : '' });
  }
  const shown = text != null ? text : show(v);
  const gap = last == null ? null : Math.round((v - last) * 100) / 100;
  const versus = gap == null ? 'Weight for this set' : gap === 0 ? 'Same weight as last time' : show(gap) + (unit && unit !== 'bodyweight' ? ' ' + unit : '') + (gap > 0 ? ' more' : ' less') + ' than last time';
  return (
    <div className="tl-weight">
      <div className="tl-weightrow">
        <button type="button" className="tl-step" onClick={() => onSet(tidy(value - st))} disabled={value <= (floor == null ? 0 : floor)} aria-label={'Weight down ' + show(st) + (unit ? ' ' + unit : '')}><svg width="24" height="24" viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true"><path d="M4 10h16v4h-16z" fill="currentColor" /></svg></button>
        <label className="tl-kg">
          {prefix && <span className="tl-pre">{prefix}</span>}
          <input type="text" inputMode="decimal" enterKeyHint="done" aria-label={'Weight' + (unit ? ' in ' + unit : '')} className="num"
            style={{ width: 'calc(' + Math.max(1, shown.replace('.', '').length) + ' * var(--tl-digit)' + (shown.indexOf('.') >= 0 ? ' + var(--tl-dot)' : '') + ')' }}
            value={shown} onFocus={e => { setText(show(value)); onEditing && onEditing(true); const el = e.target; setTimeout(() => { try { el.select(); } catch (_) {} }, 0); }}
            onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <span className="tl-unit">{unit}</span>
        </label>
        <button type="button" className="tl-step" onClick={() => onSet(tidy(value + st))} aria-label={'Weight up ' + show(st) + (unit ? ' ' + unit : '')}><svg width="24" height="24" viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true"><path d="M4 10h16v4h-16zM10 4h4v16h-4z" fill="currentColor" /></svg></button>
      </div>
      <div className="tl-versus" style={gap > 0 ? { color: 'var(--good-ink)' } : null}>{versus}</div>
      <div className="tl-ruler" aria-hidden="true"
        onPointerDown={e => { from.current = { x: e.clientX, v: value }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {} }}
        onPointerMove={move} onPointerUp={end} onPointerCancel={() => { from.current = null; setDrag(null); }}>
        {ticks.map(t => (
          <span key={t.i} className="tl-tick" style={{ left: 'calc(50% + ' + (t.i * PX - 1) + 'px)', height: t.isLast || t.big ? 16 : 9, background: t.isLast ? 'var(--text)' : 'var(--set-line)' }}>
            {t.label && <em style={t.isLast ? { fontWeight: 700, color: 'var(--text)' } : null}>{t.label}</em>}
          </span>
        ))}
        <i />
      </div>
    </div>
  );
}

/* ---- the reps -----------------------------------------------------------------------------------
   Ten keys. Tapping the number you got IS logging the set. The ones the plan asks for are solid, and
   the gold one is what you did last time: the number to match or beat. */
function padWindow(lo, hi, last) {
  let from = lo === hi ? lo - 5 : lo - 3;
  from = Math.max(from, hi - 9);
  if (last > 0) { if (last < from) from = last; if (last > from + 9) from = last - 9; }
  return Math.max(1, from);
}
// Which key is gold. Same reps at the same weight; one fewer once the weight has gone up, and never
// under the bottom of the range unless you were already under it.
function padGold(lo, last, kg) {
  const reps = +(last && last.reps) || 0, was = +(last && last.weightKg) || 0;
  if (!(reps > 0)) return null;
  if (!(kg > was + 0.01) || !(was > 0)) return reps;
  // Heavier than last time: what last time's set says you can do with this, and never under the plan.
  const est = Math.floor(30 * (was * (1 + reps / 30) / kg - 1) + 0.5);
  return Math.max(1, Math.min(reps - 1, Math.max(reps >= lo ? lo : 1, est)));
}
function RepPad({ lo, hi, from, gold, onLog, disabled, what }) {
  return (
    <div className={'tl-pad' + (disabled ? ' off' : '')} role="group" aria-label="Reps you got">
      {Array.from({ length: 10 }, (_, i) => {
        const n = from + i, isGold = n === gold && !disabled, inside = n >= lo && n <= hi;
        return (
          <button key={n} type="button" disabled={disabled} onClick={() => onLog(n)}
            className={'num' + (isGold ? ' ms-a gold' : inside ? ' in' : '')}
            aria-label={'Log ' + n + (n === 1 ? ' rep' : ' reps') + (what ? ' at ' + what : '') + (isGold ? ', about what you did last time' : '')}>{n}</button>
        );
      })}
    </div>
  );
}

// Reps left in the tank on the set just logged. Asked only where the plan leaves some, never required.
function LeftScale({ value, onPick }) {
  return (
    <div className="tl-left" role="group" aria-label="Reps you had left">
      {[0, 1, 2, 3, 4].map(r => (
        <button key={r} type="button" aria-pressed={value === r} aria-label={(r === 4 ? '4 or more' : r) + ' left'} onClick={() => onPick(r)} className={value === r ? 'on' : ''}>{r === 4 ? '4+' : r}</button>
      ))}
    </div>
  );
}

// A plain list of rows in a Sheet: what to do, and one line on what it costs or means.
function OptionRows({ rows, onClose }) {
  return (
    <div className="flex flex-col">
      {rows.filter(Boolean).map((o, i) => (
        <button key={i} type="button" disabled={o.disabled} aria-pressed={o.on == null ? undefined : o.on}
          onClick={() => { if (!o.keepOpen) onClose(); if (o.onClick) o.onClick(); }}
          className="tl-opt" style={o.danger ? { color: 'var(--danger-ink)' } : null}>
          <span className="flex items-baseline justify-between gap-3 text-[16px]" style={{ fontWeight: 600 }}><span className="min-w-0">{o.label}</span>{o.mark && <span className="text-[13px] shrink-0" style={{ color: o.on ? 'var(--link)' : o.mark === 'Done' ? 'var(--good-ink)' : 'var(--muted)' }}>{o.mark}</span>}</span>
          {o.sub && <span className="block text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---- short on time ------------------------------------------------------------------------------
   Say how long you have, see exactly what goes, then start. `lines` is what is still to do (see
   Training.fitSession); `nameOf` names a line; `onApply` gets the answer. Each choice is priced with
   the time it comes to, and one the session already fits says so. */
function ShortSheet({ lines, nameOf, custom, onApply, onClose, go }) {
  const now = Training.linesMinutes(lines);
  const picks = [30, 45, 60].filter(m => m < now + 15);
  const [mins, setMins] = useState(() => (picks.filter(m => m < now).slice(-1)[0] || picks[0] || 30));
  const fit = Training.fitSession(lines, mins, { custom });
  const say = (o) => o.type === 'pair' ? ['Pair ' + nameOf(o.a) + ' with ' + nameOf(o.b), 'No rest between them']
    : o.type === 'sets' ? [nameOf(o.key), o.from + ' sets down to ' + o.to] : ['Skip ' + nameOf(o.key), 'Something else trains it, or it matters least'];
  return (
    <Sheet title="Short on time" onClose={onClose}>
      <p className="text-[15px]" style={{ color: 'var(--text2)' }}>About {now} min as planned. How long have you got?</p>
      <Seg value={mins} onChange={setMins} options={picks.map(m => ({ v: m, l: m + ' min' }))} />
      {fit.ops.length === 0 ? <p className="text-[15px]">It already fits. Nothing has to go.</p> : (
        <div>
          <SheetLabel>What changes, about {fit.after} min</SheetLabel>
          {fit.ops.map((o, i) => {
            const [a, b] = say(o);
            return <div key={i} className="py-2.5" style={{ borderTop: i ? '1px solid var(--hairline)' : 'none' }}><div className="text-[15px]" style={{ fontWeight: 600 }}>{a}</div><div className="text-[13px]" style={{ color: 'var(--muted)' }}>{b}</div></div>;
          })}
          {!fit.fits && <p className="text-[13px] mt-2" style={{ color: 'var(--muted)' }}>That is as short as it goes and still be the session.</p>}
        </div>
      )}
      <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Today only. Next week is the full session.</p>
      <Btn disabled={!fit.ops.length} style={fit.ops.length ? null : { opacity: 0.45 }} onClick={() => { onApply(fit); onClose(); }}>{go || 'Cut it to ' + fit.after + ' min'}</Btn>
    </Sheet>
  );
}
