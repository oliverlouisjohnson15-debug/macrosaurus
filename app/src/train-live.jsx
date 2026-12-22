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
