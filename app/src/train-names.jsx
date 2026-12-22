/* ---- train names -------------------------------------------------------------------------
 * one name per machine: photograph it, or tidy the names already saved
 *
 * Design 50. The engine owns the rules (Training.styleName, machineName, readMachineScan, nameTidy);
 * this asks and shows. A photo can only ever come back as a maker plus a lift from OUR library, so the
 * same machine is called the same thing however many times it is photographed.
 * ------------------------------------------------------------------------------------- */

// Reads one photo. The fast model first; the stronger one only when that is not sure, so most scans
// cost a fraction of a penny and take a second.
async function readMachinePhoto(file, { custom, planId }) {
  const list = Training.scanLibrary().map(e => e.id + '|' + e.name).join('\n');
  const plan = planId ? Training.byId(planId) : null;
  const note = plan ? 'Their plan has them doing: ' + plan.name + '. Only a hint, trust the photo.' : 'No hint about the lift.';
  const ask = async (model) => Training.readMachineScan(
    await claudeVision([file], note, { model, maxTokens: 500, maxImg: 1024, cacheText: MACHINE_PROMPT + '\n\nTHE LIST (id|name):\n' + list, mock: MOCK_MACHINE }), custom, planId);
  // The one free go is one call on the server, so it gets the stronger reader straight away.
  if (window.MISPREMIUM !== true) return (await ask(AI_MODEL)) || { ok: false };
  let r = null;
  try { r = await ask(AI_MODEL_FAST); } catch (e) { if (e && e.aiError) throw e; }
  if (r && r.ok && r.sure) return r;
  const better = await ask(AI_MODEL).catch(e => { if (r && r.ok) return null; throw e; });
  return better && better.ok ? better : r || { ok: false };
}
const MOCK_MACHINE = { machine: true, maker: 'Hammer Strength', lifts: [{ id: 'machine_incline', sure: 0.92 }, { id: 'machine_press', sure: 0.3 }], unit: 'kg', per_side: true, step: 5 };

function MachineScan({ db, update, gym, planId, initial, onDone, onClose, z = 90 }) {
  const t = tdb(db);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(initial || null);      // Training.readMachineScan's answer
  const [err, setErr] = useState('');
  const [at, setAt] = useState(initial && initial.sure ? 0 : null);
  const [url, setUrl] = useState(null);
  const [byHand, setByHand] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  // The copy with the most sets on it is the one to offer, when somebody has saved a machine twice.
  const used = useMemo(() => {
    const n = {};
    t.logs.forEach(l => (l.sets || []).forEach(s => { if (s.done) n[s.exerciseId] = (n[s.exerciseId] || 0) + 1; }));
    return t.custom.slice().sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0));
  }, [t.custom, t.logs]);
  const take = async (files) => {
    const f = files && files[0];
    if (!f) return;
    if (window.MISPREMIUM !== true && !tasteLeft('machine_scan')) { try { window.MPAYWALL && window.MPAYWALL({ type: 'premium_required', feature: 'machine_scan' }); } catch (_) {} return; }
    setErr(''); setRead(null); setAt(null); setBusy(true);
    try { setUrl(URL.createObjectURL(f)); } catch (_) {}
    try {
      const r = await readMachinePhoto(f, { custom: used, planId });
      tasteUsed('machine_scan');
      if (!r.ok) setErr('I couldn\u2019t tell what that is. Try the whole machine from the front, or its name plate.');
      else { setRead(r); setAt(r.sure ? 0 : null); }
    } catch (e) {
      if (!(e && e.aiError && /premium|limit|budget/.test(e.aiError.type || ''))) setErr('That photo didn\u2019t go through. Check your signal and try again, or add it by hand.');
    }
    setBusy(false);
  };
  const pick = read && at != null ? read.options[at] : null;
  const saved = pick && pick.saved;
  const plan = planId ? Training.byId(planId, t.custom) : null;
  const save = () => {
    if (saved) { onDone(saved.id); return; }
    const id = 'cu_' + trainUid();
    const from = Training.variationOf(pick.id, 'x', t.custom);
    trainUpdate(update, (tr) => {
      const made = { id, name: pick.name, equipment: from.equipment, pattern: from.pattern, profile: from.profile, primary: from.primary, secondary: from.secondary, custom: true, variantOf: pick.id };
      if (read.maker) made.brand = read.maker;
      if (read.load) made.load = read.load;
      tr.custom.push(made);
    });
    onDone(id);
  };
  const shoot = (label, quiet) => (
    <label className={quiet ? 'tl-link w-full flex items-center justify-center cursor-pointer' : 'pixel-btn w-full flex items-center justify-center gap-2 text-[15px] cursor-pointer'}
      style={quiet ? { minHeight: 44 } : { minHeight: 52, fontWeight: 700, background: 'var(--accent)', color: 'var(--on-accent)' }}>
      {!quiet && <Icon.cam width="24" height="24" />} {label}
      <input type="file" accept="image/*" className="sr-only" aria-label={label} disabled={busy} onChange={e => { take(e.target.files); e.target.value = ''; }} />
    </label>
  );
  return (
    <Sheet title={busy ? 'Reading it' : pick ? 'Found it' : read ? 'Which is it?' : 'Photograph the machine'} onClose={onClose} z={z}>
      {url && <img src={url} alt="Your photo of the machine" style={{ width: '100%', height: read ? 120 : 200, objectFit: 'cover', border: '2px solid var(--border)' }} />}
      {busy && <p role="status" className="text-[15px]" style={{ color: 'var(--text2)' }}>Looking for the maker and what it trains…</p>}
      {!busy && !read && !err && <p className="text-[15px] leading-snug" style={{ color: 'var(--text2)' }}>Get the whole machine in, or just its name plate. You get its maker and lift under one tidy name{gym ? ', saved to ' + gym.name : ''}.</p>}
      {err && <p role="alert" className="text-[15px] leading-snug">{err}</p>}
      {read && !busy && (<>
        {(at == null || read.options.length > 1) && (
          <div role="radiogroup" aria-label="Which lift">
            {read.options.map((o, i) => (
              <button key={o.id} type="button" role="radio" aria-checked={at === i} onClick={() => setAt(i)} className="tl-opt" style={at === i ? { background: 'var(--sunk)', padding: '10px 12px' } : null}>
                <span className="block text-[17px]" style={{ fontWeight: at === i ? 700 : 600 }}>{o.name}</span>
                <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{o.saved ? 'You already have this one' : o.lift}</span>
              </button>
            ))}
          </div>
        )}
        {pick && read.options.length === 1 && <div><div className="text-[20px]" style={{ fontWeight: 700 }}>{pick.name}</div><div className="text-[13px]" style={{ color: 'var(--muted)' }}>{saved ? 'You already have this one' : pick.lift}</div></div>}
        {pick && <p className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
          {saved ? 'Saved as ' + saved.name + ', so its history carries on.'
            : [read.maker ? null : 'I couldn\u2019t see a maker, so it has the plain name.', read.load ? 'Weights read in ' + (read.load.unit === 'pin' ? 'pins' : read.load.unit) + (read.load.perSide ? ', plates on one side' : '') + '.' : null, gym ? 'Saved to ' + gym.name + '.' : null].filter(Boolean).join(' ')}
          {plan && plan.id !== pick.id && plan.variantOf !== pick.id && plan.primary[0] !== (Training.byId(pick.id) || { primary: [] }).primary[0] ? ' Your plan asks for ' + plan.name.toLowerCase() + ', which works something else.' : ''}
        </p>}
        {pick && <Btn className="w-full" style={{ minHeight: 52 }} onClick={save}>{saved ? 'Use the one I have' : 'Save and use it'}</Btn>}
      </>)}
      {!busy && (read ? shoot('Take another photo', true) : shoot(err ? 'Try another photo' : 'Take a photo'))}
      {!busy && <button type="button" className="tl-link w-full" onClick={() => setByHand(true)}>{read ? 'None of these, add it by hand' : 'Add it by hand'}</button>}
      {!busy && !read && window.MISPREMIUM !== true && <p className="text-[13px] text-center" style={{ color: 'var(--muted)' }}>{tasteLeft('machine_scan') ? 'Your first one is free.' : 'Photographing machines is part of Premium.'}</p>}
      {byHand && <CustomExercise db={db} update={update} basedOn={pick ? pick.id : planId || null} initialName={pick ? pick.name : undefined} brandChips noScan onDone={onDone} onClose={() => setByHand(false)} />}
    </Sheet>
  );
}

/* Tidy names. Two halves: machines saved more than once, each a choice, and names not in the one
   style, done together. Everything here is undone with one tap, because the whole training record is
   put back as it was. */
function NameTidySheet({ db, update, showToast, onClose }) {
  const t = tdb(db);
  const said = t.prefs.notTwins || [];
  const keyOf = (g) => [g.keep.id].concat(g.fold.map(x => x.id)).sort().join('+');
  const tidy = useMemo(() => Training.nameTidy(t), [t.custom, t.logs]);
  const total = (g) => g.counts.reduce((a, n) => a + n, 0);
  const twice = tidy.twice.filter(g => said.indexOf(keyOf(g)) < 0).sort((a, b) => total(b) - total(a));
  const [all, setAll] = useState(false);
  const change = (msg, fn) => {
    const was = db.training;
    trainUpdate(update, fn);
    showToast && showToast(msg, 'Undo', () => update(d => { d.training = was; return d; }));
  };
  const sets = (n) => (n ? n + (n === 1 ? ' set' : ' sets') : 'never used');
  const shown = all ? tidy.rename : tidy.rename.slice(0, 5);
  return (
    <Sheet title="Tidy names" onClose={onClose} z={85}>
      {twice.length > 0 && (
        <div>
          <SheetLabel>Saved more than once</SheetLabel>
          {twice.map(g => (
            <div key={g.keep.id} className="py-3" style={{ borderBottom: '1px solid var(--hairline)' }}>
              <div className="text-[17px]" style={{ fontWeight: 700 }}>{g.keep.name}</div>
              <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>{g.was.map((n, i) => n + ', ' + sets(g.counts[i])).join('. ')}.</div>
              <div className="flex gap-4">
                <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => change(g.was.length + ' became one ' + g.keep.name + '.', (tr) => {
                  g.fold.forEach(x => Training.mergeExercise(tr, x.id, g.keep.id));
                  const k = tr.custom.filter(x => x.id === g.keep.id)[0]; if (k) k.name = g.keep.name;
                })}>Make it one</button>
                <button type="button" className="tl-link" style={{ color: 'var(--muted)' }} onClick={() => trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { notTwins: (tr.prefs.notTwins || []).concat([keyOf(g)]) }); })}>They are different</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {tidy.rename.length > 0 && (
        <div>
          <SheetLabel>One style for the rest</SheetLabel>
          <p className="text-[13px] leading-snug mt-1" style={{ color: 'var(--muted)' }}>Maker first, then the lift. Nothing logged changes.</p>
          {shown.map(r => (
            <div key={r.id} className="py-2" style={{ borderBottom: '1px solid var(--hairline)' }}>
              <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{r.from}</span>
              <span className="block text-[15px]" style={{ fontWeight: 600 }}>{r.to}</span>
            </div>
          ))}
          {tidy.rename.length > shown.length && <button type="button" className="tl-link" style={{ paddingLeft: 0 }} onClick={() => setAll(true)}>{tidy.rename.length - shown.length} more</button>}
          <Btn className="w-full mt-3" style={{ minHeight: 52 }} onClick={() => change(tidy.rename.length + (tidy.rename.length === 1 ? ' name' : ' names') + ' tidied.', (tr) => {
            tidy.rename.forEach(r => { const c = tr.custom.filter(x => x.id === r.id)[0]; if (c) c.name = r.to; });
          })}>{tidy.rename.length === 1 ? 'Tidy this name' : 'Tidy all ' + tidy.rename.length}</Btn>
        </div>
      )}
      {!twice.length && !tidy.rename.length && <p className="text-[15px]" style={{ color: 'var(--text2)' }}>Every machine has one name, in one style.</p>}
    </Sheet>
  );
}
// How much there is to tidy, for the row that opens it. 0 hides the row.
function nameTidyCount(t) {
  const said = t.prefs.notTwins || [];
  const r = Training.nameTidy(t);
  return { twice: r.twice.filter(g => said.indexOf([g.keep.id].concat(g.fold.map(x => x.id)).sort().join('+')) < 0).length, rename: r.rename.length };
}
