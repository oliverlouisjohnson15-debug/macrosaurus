/* ---- train ----------------------------------------------------------------------
 * everything that happens around a block: the shelf, coverage, the review, the library, importing, gyms, and the write-ups
 *
 * Part of the Train module, which was one 6,200-line file. The sources have no imports:
 * build.mjs concatenates them in the order given by app/src/manifest.json and hands the lot
 * to Babel, so everything here shares one scope with the rest of the app. Function
 * declarations hoist across the whole bundle, which is why these files can call each other
 * freely; module-level `const` does not, so anything declared with one has to appear before
 * the code that reads it AT MODULE SCOPE. Nothing here does, but that is the rule.
 * ------------------------------------------------------------------------------------- */
function BlockList({ db, update, showToast, onBack, onOpen, onNew, onCoverage, onReview, onStart }) {
  useBackClose(onBack);
  const t = tdb(db);
  const today = Store.todayISO();
  const [confirm, setConfirm] = useState(null);
  const [fixing, setFixing] = useState(null);
  const live = activeBlock(db);
  const liveId = live ? live.id : null;
  // What is running first, then most recently started. An undated block sorts last: it is one that
  // was never actually begun, which is exactly the kind you came here to throw away.
  const fixes = {};
  t.blocks.forEach(b => { fixes[b.id] = Training.blockFixes(b, t.custom); });
  const blocks = t.blocks.slice().sort((a, b) => {
    if ((a.id === liveId) !== (b.id === liveId)) return a.id === liveId ? -1 : 1;
    return String(b.startISO || '').localeCompare(String(a.startISO || ''));
  });

  function remove(block) {
    // Same two steps as the editor's delete: pull the public copy first, so a block that was shared
    // does not outlive the copy you can see.
    if (block.shared) retractPublicBlock(block.id);
    trainUpdate(update, (tr, d) => { tr.blocks = tr.blocks.filter(b => b.id !== block.id); tombstone(d, [block.id]); });
    showToast && showToast('Programme deleted.');   // ConfirmDialog closes itself once onConfirm returns
  }

  // Load a block file: a plan somebody already owns, brought straight in. It goes into THEIR blocks
  // and nowhere else - nothing here publishes, and a plan bought from a coach is not ours to put in
  // front of anybody else.
  //
  // Two kinds land here. A block file (.json) has already been read exactly. A SPREADSHEET is read
  // exactly right now: Training.blocksFromGrid takes the grid off the sheet - every set, rep range,
  // RIR pair, rest, substitution and note, all twelve weeks of it - and no model sees it.
  const [loadBusy, setLoadBusy] = useState('');
  async function loadBlockFile(file) {
    if (!file) return;
    setLoadBusy('Reading it...');
    try {
      const sheet = /\.xlsx$/i.test(file.name || '') || (file.type || '').indexOf('spreadsheetml') !== -1;
      const res = sheet ? await blocksFromSpreadsheet(file, t.custom) : Training.blocksFromFile(await file.text(), { custom: t.custom, fileName: file.name });
      if (!res || !res.blocks.length) throw new Error('I could not find a written programme in that. A block file, or a spreadsheet with a week marker, a day name and one movement a row.');
      addOwnedBlocks(update, res);
      showToast && showToast(res.blocks.length === 1 ? 'Programme added.' : res.blocks.length + ' programmes added.');
      setLoadBusy(res.problems.length ? res.problems.slice(0, 3).join('. ') + '.' : '');
    } catch (e) {
      setLoadBusy((e && e.message) || 'That file could not be read.');
    }
  }

  function statusOf(block) {
    const prog = Training.blockProgress(block, today);
    if (block.id === liveId && !prog.done) return prog.notStarted ? 'Starts ' + weekRangeLabel(block.startISO, 1).split(' to ')[0] : 'Running · week ' + prog.week + ' of ' + block.weeks;
    if (prog.done) return 'Finished';
    return 'Not running';
  }

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title="Saved programmes" />
      <div className="text-[13px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
        Every programme you have started or saved. Tap one to change it, or delete one you made by mistake. The sessions you logged against it are kept either way.
      </div>

      {/* The design's empty slot: a dashed frame, not a solid card. A card says "here is a thing";
          this has to say "here is where a thing would go", and a dashed edge is how every design
          since graph paper has said that. */}
      {!blocks.length && (
        <div className="p-5 text-center mb-4" style={{ border: '2px dashed var(--border)' }}>
          <div className="text-[15px] mb-1" style={{ fontWeight: 600 }}>Nothing here yet</div>
          <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
            Pick a programme below. Anything you start or save for later lands here.
          </div>
        </div>
      )}

      {blocks.map(block => {
        const comp = Training.completion(block, t.logs.filter(l => l.blockId === block.id), Store.todayISO());
        const running = block.id === liveId && !Training.blockProgress(block, today).done;
        const prog = Training.blockProgress(block, today);
        const pct = comp.total > 0 ? comp.done / comp.total : 0;
        return (
          <Card key={block.id} className="p-0 overflow-hidden mb-3">
            {/* The head carries the block's STATE, which is the thing you scan this list for, and
                leaves the body to carry the block. It was a muted line of text under the name,
                reading as a third tier of caption. */}
            <CardHead title={running ? 'Running' : prog.done ? 'Archived' : 'Not running'}
              right={running ? 'Week ' + prog.week + ' of ' + block.weeks : prog.done ? 'Finished' : (block.startISO ? null : 'Never started')} />
            <div className="p-3.5">
            <div className="flex items-start justify-between gap-2">
              <button onClick={() => onOpen(block.id)} className="min-w-0 flex-1 text-left">
                <span className="block text-[15px] font-semibold leading-tight" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{block.name}</span>
                {/* What KIND of block it is, in the same words the builder's panel header uses.
                    "4 days a week" does not distinguish an upper/lower from a push/pull/legs, and
                    that is the first thing you want when picking one out of a list of six. */}
                <span className="block text-[12px] tnum mt-1" style={{ color: 'var(--muted)' }}>
                  {(read => read ? read.splitName + ' · ' + read.weekSets + ' sets a week' : (block.daysPerWeek || (block.days || []).length) + ' days a week')(readBlock(block))}
                </span>
                <span className="block text-[12px] tnum mt-0.5" style={{ color: 'var(--muted2)' }}>
                  {comp.done} of {comp.total} sessions logged{block.shared ? ' · shared' : ''}
                </span>
              </button>
              <button onClick={() => setConfirm(block)} aria-label={'Delete ' + block.name}
                className="hit shrink-0 px-2 py-1 text-[12px] underline" style={{ color: 'var(--danger-ink)' }}>Delete</button>
            </div>
            {/* How far through it you are, in the house meter. The design gives every block one, and
                it is the difference between reading "7 of 16" and seeing it. */}
            <div className="flex gap-[1px] mt-2.5" style={{ border: '2px solid var(--border)', background: 'var(--border)' }}>
              {Array.from({ length: 20 }, (_, i) => (
                <i key={i} className="flex-1" style={{ height: 11, background: i < Math.round(pct * 20) ? (prog.done ? 'var(--good)' : 'var(--link)') : 'var(--track)' }} />
              ))}
            </div>
            {/* A block built before a rule existed does not get it retroactively, and the ones that
                show are the ones you read every day. Offered, never applied quietly: two of these
                three change what the block asks of you. */}
            {fixes[block.id] && fixes[block.id].length > 0 && (
              <button onClick={() => setFixing(block)} className="w-full text-left mt-3 pt-3 text-[12px]" style={{ borderTop: '2px solid var(--border)', color: 'var(--warn)' }}>
                {fixes[block.id].length} thing{fixes[block.id].length === 1 ? '' : 's'} here predate how the app builds blocks now &rsaquo;
              </button>
            )}
            {/* Framed buttons, per the design, not a row of blue-ish words. These are the two things
                you came to this card to do, and a text link at 12px is the weakest control the app
                has for the strongest intent on the row. */}
            <div className="flex gap-2 mt-3">
              {!block.startISO && (
                <Btn kind="ghost" className="flex-1" onClick={() => onStart(block)}>Start this programme</Btn>
              )}
              <button onClick={() => onCoverage(block.id)} className="pixel-btn flex-1 py-2.5 text-[12.5px]" style={{ borderWidth: 2, background: 'var(--surface2)' }}>What it covers</button>
              {comp.done > 0 && (
                <button onClick={() => onReview(block.id)} className="pixel-btn flex-1 py-2.5 text-[12.5px]" style={{ borderWidth: 2, background: 'var(--surface2)' }}>How it went</button>
              )}
            </div>
            </div>
          </Card>
        );
      })}

      {/* One way to get another one, at the bottom where the design puts it, reachable whether the
          list is empty or twelve long: the programmes. */}
      <div className="mt-1">
        <Btn className="w-full" onClick={onNew}>Pick a programme</Btn>
      </div>

      {/* A block you already own, as a file. The wizard's importer reads a plan somebody photographed
          and has to guess at every line; a file has already been read exactly, so this path does no
          guessing at all - and it is the honest way to bring in a programme you paid for, because
          nothing about it is published or shared. */}
      <label className={'flex items-center justify-center text-[13px] mt-2 ' + (loadBusy === 'Reading it...' ? 'opacity-60' : 'cursor-pointer')}
        style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
        {loadBusy === 'Reading it...' ? loadBusy : 'Load a programme file or spreadsheet'}
        <input type="file" className="hidden" accept=".json,application/json,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={loadBusy === 'Reading it...'}
          onChange={e => { loadBlockFile(e.target.files && e.target.files[0]); e.target.value = ''; }} />
      </label>
      {loadBusy && loadBusy !== 'Reading it...' && (
        <div className="text-[13px] mb-4 leading-snug px-3 py-2.5" style={{ background: 'var(--sunk)' }}>{loadBusy}</div>
      )}

      {fixing && (() => {
        const list = Training.blockFixes(fixing, t.custom);
        const LABEL = {
          dayName: 'Name the days for what they train',
          blockName: 'Name the programme for what it is',
          asWritten: 'Run it as its author wrote it',
        };
        function applyKinds(kinds, msg) {
          trainUpdate(update, (tr) => {
            const i = tr.blocks.findIndex(b => b.id === fixing.id);
            if (i >= 0) Training.applyBlockFixes(tr.blocks[i], kinds, tr.custom || []);
          });
          showToast && showToast(msg);
        }
        const actions = list.map(f => ({
          label: LABEL[f.kind] || f.kind,
          sub: f.from + '  \u2192  ' + f.to,
          onClick: () => applyKinds([f.kind], 'Done. Your logged sessions are untouched.'),
        }));
        if (list.length > 1) {
          actions.push({
            label: 'All of it',
            sub: 'Applies the ' + list.length + ' changes above',
            onClick: () => applyKinds(list.map(f => f.kind), 'Programme brought up to date.'),
          });
        }
        return <ActionSheet kicker="Repairs" title={'Bring "' + fixing.name + '" up to date'} actions={actions} onClose={() => setFixing(null)} />;
      })()}
      {confirm && (
        <ConfirmDialog title={'Delete "' + confirm.name + '"?'}
          body={(Training.completion(confirm, t.logs.filter(l => l.blockId === confirm.id), Store.todayISO()).done
            ? 'The sessions you already logged against it are kept, and still count towards your history. Only the plan goes. '
            : 'Nothing has been logged against it, so nothing else goes with it. ')
            + 'This cannot be undone.'}
          onConfirm={() => remove(confirm)} onClose={() => setConfirm(null)} />
      )}
    </div>
  );
}

// ---- coverage screen --------------------------------------------------------------------------
function CoverageScreen({ db, update, isPremium, onUpgrade, blockId, onBack }) {
  useBackClose(onBack);
  const t = tdb(db);
  const block = t.blocks.filter(b => b.id === blockId)[0] || activeBlock(db);
  // Same rule as everywhere else that draws a coverage bar: the block decides which landmarks it is
  // measured against, because six sets means two different things on the two styles.
  const targets = trainTargets(db, block ? block.style : undefined);
  const today = Store.todayISO();
  const prog = block ? Training.blockProgress(block, today) : null;
  const [week, setWeek] = useState(prog ? prog.week : 1);
  const [lens, setLens] = useState('planned');
  const [advice, setAdvice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [allMuscles, setAllMuscles] = useState(false);
  const [pickedMuscle, setPickedMuscle] = useState(null);

  // Performed is judged over the last seven days, which is how anyone actually thinks about a week.
  const weekAgo = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 86400000).toISOString().slice(0, 10);
  const recentLogs = t.logs.filter(l => l.dateISO >= weekAgo && l.dateISO <= today);
  const volume = lens === 'planned' && block
    ? Training.blockWeekVolume(block, week, t.custom)
    : Training.performedVolume(recentLogs, t.custom);
  const cov = Training.coverage(volume, targets);
  const freq = block ? Training.frequency(Training.weekSessions(block, week), t.custom) : {};

  async function askAI() {
    const taste = !isPremium && tasteLeft('coverage_advice');
    if (!isPremium && !taste) { onUpgrade && onUpgrade('coverage'); return; }
    setBusy(true);
    try {
      const res = await coverageAdvice(db, cov, block, week);
      setAdvice(res);
      if (taste) tasteUsed('coverage_advice');
    } catch (e) {
      setAdvice({ error: 'Could not reach ' + buddyName(db) + ' just now. The numbers above are still right.' });
    }
    setBusy(false);
  }

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Back" title={'Muscle coverage'} />
      
      <Collapsible label="Hard sets per muscle, per week" sub="How this is counted" variant="inline" className="mb-4">
        <div className="text-[12px] leading-snug mt-2" style={{ color: 'var(--muted)' }}>
          A movement gives a full set to what it mainly works and half a set to what it assists, which is how a coach counts it. The band beside each muscle is the range that grows it: below the first number you are only maintaining, above the second you are past what you can recover from.
        </div>
      </Collapsible>

      <div className="flex items-center gap-2 mb-4">
        <Pill value={lens} onChange={setLens} options={[{ v: 'planned', l: 'Planned' }, { v: 'done', l: 'Last 7 days' }]} />
      </div>

      {lens === 'planned' && block && (
        <div className="flex gap-2 mb-4">
          {Array.from({ length: block.weeks }, (_, i) => i + 1).map(w => (
            <button key={w} onClick={() => setWeek(w)} className="pixel-box flex-1 py-2 pf text-[11px]"
              style={{ background: week === w ? '#fff' : 'var(--surface2)', color: week === w ? '#111' : 'var(--text2)' }}>W{w}</button>
          ))}
        </div>
      )}

      <Card className="p-4 mb-4">
        <MuscleMap coverage={cov} onPick={(m) => setPickedMuscle(pickedMuscle === m ? null : m)} picked={pickedMuscle} />
        {pickedMuscle && (() => {
          const r = cov.rows.filter(x => x.muscle === pickedMuscle)[0];
          return r ? (
            <div className="text-[13px] mt-3 text-center" style={{ color: 'var(--text2)' }}>
              <strong>{r.label}</strong>: {r.sets} {r.sets === 1 ? 'set' : 'sets'}{r.mev ? ' against a range of ' + r.mev + ' to ' + r.mrv : ', which this style does not programme'}.
            </div>
          ) : null;
        })()}
      </Card>

      <Card className="p-4 mb-4">
        <div className="flex items-baseline justify-between mb-4">
          <div className="pf text-[18px]" style={{ color: cov.score >= 70 ? 'var(--good)' : cov.score >= 40 ? 'var(--warn)' : 'var(--danger)' }}>{cov.score}%</div>
          <div className="text-[11px] text-right" style={{ color: 'var(--muted)' }}>{cov.totalSets} hard sets counted<br /><span style={{ color: 'var(--muted2)' }}>across every muscle</span></div>
        </div>
        {/* Collapsed to the three closest to a band edge only when the week is clean - which is the
            state a working block is in most weeks, and seventeen identical green bars answering a
            question nobody asked was the flattest screen in the module. The moment anything IS short
            or over, the fuller picture is the more useful default: a gap is a question about the
            whole week, not one muscle. */}
        {(() => {
          const clean = cov.gaps.length === 0 && cov.overs.length === 0;
          if (!clean || allMuscles) return <CoverageBars coverage={cov} />;
          const edge = r => Math.min(Math.abs(r.sets - r.mev), Math.abs(r.sets - r.mrv));
          const worst = cov.rows.slice().sort((a, b) => edge(a) - edge(b)).slice(0, 3);
          return (
            <>
              <div className="text-[12px] mb-3 leading-snug" style={{ color: 'var(--muted)' }}>
                Nothing to fix. The three closest to their band's edge, if you want somewhere to look:
              </div>
              <div className="flex flex-col gap-2.5">
                {worst.map(r => <CoverageRow key={r.muscle} row={r} compact />)}
              </div>
            </>
          );
        })()}
        {cov.gaps.length === 0 && cov.overs.length === 0 && (
          <button onClick={() => setAllMuscles(v => !v)} className="w-full text-left mt-3 pt-3 text-[12px]"
            style={{ borderTop: '2px solid var(--border)', color: 'var(--accent-ink)' }}>
            {allMuscles ? 'Show fewer' : 'All ' + cov.rows.length + ' muscles · open ›'}
          </button>
        )}
      </Card>

      {cov.gaps.length > 0 && (
        <Card className="p-4 mb-4">
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--muted)' }}>What is short</div>
          {cov.gaps.slice(0, 5).map(g => (
            <div key={g.muscle} className="mb-4">
              <div className="text-[13px] mb-2">{gapSentence(g)}</div>
              <div className="flex gap-2 flex-wrap">
                {Training.suggestFor(g.muscle, {
                  equipment: t.prefs.equipment, dislikes: t.prefs.dislikes, custom: t.custom, limit: 3,
                  currentExerciseIds: block ? Training.weekSessions(block, week).reduce((a, s) => a.concat(s.exercises.map(e => e.exerciseId)), []) : [],
                }).map(e => (
                  <span key={e.id} className="pixel-box px-2 py-1 text-[11px]" style={{ background: 'var(--surface2)', color: 'var(--text2)' }}>{e.name}</span>
                ))}
              </div>
            </div>
          ))}
          <button onClick={askAI} disabled={busy} className="pixel-btn w-full py-3 font-bold mt-1" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            {busy ? 'Thinking...' : 'Ask what to change' + tasteSuffix('coverage_advice')}
          </button>
        </Card>
      )}

      {advice && <BuddySays db={db} tone={advice.error ? 'var(--warn)' : null}>{advice.error || advice.text}</BuddySays>}

      {block && lens === 'planned' && (
        <Card className="p-4 mb-4">
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--muted)' }}>How often each muscle is hit</div>
          <div className="text-[12px] leading-relaxed" style={{ color: 'var(--muted)' }}>
            Twice a week beats once at the same total. {(() => {
              const once = Training.MUSCLES.filter(m => freq[m] === 1 && cov.rows.filter(r => r.muscle === m)[0].sets >= cov.rows.filter(r => r.muscle === m)[0].mev);
              return once.length
                ? once.slice(0, 4).map(m => Training.MUSCLE_LABEL[m]).join(', ') + (once.length > 4 ? ' and others are' : (once.length === 1 ? ' is' : ' are')) + ' getting all their work in one session.'
                : 'Everything you train enough of is spread over at least two sessions.';
            })()}
          </div>
        </Card>
      )}

      <div className="text-[11px] leading-snug" style={{ color: 'var(--muted2)' }}>
        These bands are a starting point, not a rule. They move as your blocks teach us what you actually recover from.
      </div>
    </div>
  );
}

// ---- block review -----------------------------------------------------------------------------
// The "+ N more" fold for a list of lifts, where a review shows only the biggest movers up front.
// A local toggle rather than state lifted into the caller: nothing outside this list needs to know.
function ExpandableLiftList({ lifts }) {
  const [open, setOpen] = useState(false);
  const row = l => (
    <div key={l.exerciseId} className="flex items-baseline justify-between gap-2 px-3.5 py-2.5" style={{ borderTop: '2px solid var(--border)' }}>
      <div className="min-w-0">
        <div className="text-[13px] truncate">{l.name}</div>
        <div className="text-[11px]" style={{ color: 'var(--muted2)' }}>{l.sessions} sessions</div>
      </div>
      <div className="text-right whitespace-nowrap">
        <div className="text-[13px] font-bold" style={{ color: l.deltaPct > 1 ? 'var(--good)' : l.deltaPct < -1 ? 'var(--danger)' : 'var(--muted)' }}>
          {l.deltaPct > 0 ? '+' : ''}{l.deltaPct}%
        </div>
        <div className="text-[11px]" style={{ color: 'var(--muted2)' }}>est. 1RM</div>
      </div>
    </div>
  );
  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="w-full text-left px-3.5 py-3 text-[12px]"
        style={{ borderTop: '2px solid var(--border)', color: 'var(--accent-ink)' }}>
        + {lifts.length} more, all readable · show ›
      </button>
    );
  }
  return <>{lifts.map(row)}</>;
}

function BlockReviewScreen({ db, update, showToast, isPremium, onUpgrade, blockId, onBack, onNext, onRerun, onProgrammes }) {
  useBackClose(onBack);
  const t = tdb(db);
  const block = t.blocks.filter(b => b.id === blockId)[0];
  // Judged against the landmarks of the style THIS block is written for, not whatever the wizard
  // was last set to: six sets of chest is a thin week on one model and a complete one on the other.
  const targets = trainTargets(db, block ? block.style : undefined);
  const units = t.prefs.units;
  const [prose, setProse] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!block) return <div className="fade-in"><SubHeader back={onBack} backLabel="Back" title="How it went" /><div className="text-[13px]">That programme is gone.</div></div>;
  const review = Training.reviewBlock(block, t.logs, targets, t.custom, Store.todayISO());

  async function writeUp() {
    const taste = !isPremium && tasteLeft('block_review');
    if (!isPremium && !taste) { onUpgrade && onUpgrade('blockreview'); return; }
    setBusy(true);
    try { setProse(await blockReviewProse(db, review)); if (taste) tasteUsed('block_review'); }
    catch (e) { setProse('Could not reach ' + buddyName(db) + ' just now. The numbers below are still yours.'); }
    setBusy(false);
  }
  return (
    <div className="fade-in pb-2">
      <SubHeader back={onBack} backLabel="Back" title={'How it went'} />
      
      <div className="text-[12px] mb-6" style={{ color: 'var(--muted)' }}>{block.name}</div>

      <div className="grid grid-cols-3 gap-2 mb-6">
        <Card className="p-3 text-center">
          <div className="pf text-[15px]" style={{ color: review.adherence >= 80 ? 'var(--good)' : 'var(--warn)' }}>{review.adherence}%</div>
          <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>sessions done</div>
        </Card>
        <Card className="p-3 text-center">
          <div className="pf text-[15px]">{review.improved.length}</div>
          <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>lifts up</div>
        </Card>
        <Card className="p-3 text-center">
          <div className="pf text-[15px]">{fmtTonnage(review.tonnage, units)}</div>
          <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>{unitLabel(units)} moved</div>
        </Card>
      </div>

      {/* The deload question, answered from what actually happened rather than from the calendar.
          This is where the decision gets made, so it sits above everything else. */}
      {(() => {
        const d = Training.deloadAdvice(block, t.logs, targets, {
          custom: t.custom, todayISO: Store.todayISO(),
          inDeficit: !!(db.profile && db.profile.goalType === 'cut') && !db.paused,
          poorSleep: recentSleepShort(db),
        });
        const tone = d.needed ? 'var(--warn)' : d.borderline ? 'var(--muted)' : 'var(--good)';
        return (
          <Card className="p-4 mb-4" style={{ background: d.needed ? 'color-mix(in srgb, var(--warn) 12%, var(--surface2))' : 'var(--card)' }}>
            <div className="pf text-[11px] uppercase mb-2" style={{ color: tone }}>
              The verdict · {d.needed ? 'Take a lighter week' : d.borderline ? 'Your call' : 'Straight on'}
            </div>
            <div className="text-[13px] leading-snug mb-2">{d.advice}</div>
            {(d.reasons.length > 0 || review.adherence < 60) && (
              <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
                {d.reasons.map(r => r.text).join(' ')}
                {/* deloadAdvice already names the percentage when it is low enough to score, so this
                    adds the reframe without repeating the number. */}
                {review.adherence < 60 ? ' A plan you cannot get to is a plan to change, not a body to blame - shorter sessions or fewer days next time.' : ''}
              </div>
            )}
            {!d.needed && !d.borderline && (
              <div className="text-[12px] leading-snug mt-1" style={{ color: 'var(--muted2)' }}>
                A lighter week you have not earned costs you a productive one, so we only ask for it when something says you need it.
              </div>
            )}
          </Card>
        );
      })()}

      {/* The biggest movers, signed and already sorted that way by the engine, rather than ten rows
          in session order. The question this card answers is "did it work", not "list everything". */}
      {review.lifts.length > 0 && (
        <Card className="p-0 overflow-hidden mb-4">
          <CardHead title="Your lifts" right="biggest movers" />
          {review.lifts.slice(0, 3).map(l => (
            <div key={l.exerciseId} className="flex items-baseline justify-between gap-2 px-3.5 py-2.5" style={{ borderTop: '2px solid var(--border)' }}>
              <div className="min-w-0">
                <div className="text-[13px] truncate">{l.name}</div>
                <div className="text-[11px]" style={{ color: 'var(--muted2)' }}>{l.sessions} sessions</div>
              </div>
              <div className="text-right whitespace-nowrap">
                <div className="text-[13px] font-bold" style={{ color: l.deltaPct > 1 ? 'var(--good)' : l.deltaPct < -1 ? 'var(--danger)' : 'var(--muted)' }}>
                  {l.deltaPct > 0 ? '+' : ''}{l.deltaPct}%
                </div>
                <div className="text-[11px]" style={{ color: 'var(--muted2)' }}>est. 1RM</div>
              </div>
            </div>
          ))}
          {review.lifts.length > 3 && <ExpandableLiftList lifts={review.lifts.slice(3)} />}
        </Card>
      )}

      {review.stalled.length > 0 && (
        <Card className="p-4 mb-4">
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--warn)' }}>Stalled</div>
          {review.stalled.map(l => (
            <div key={l.exerciseId} className="text-[12px] mb-2 leading-snug">
              <span className="font-bold">{l.name}.</span> {l.stall.advice}
            </div>
          ))}
        </Card>
      )}

      {/* The block you just ran, in the same grid the builder drew it in. Closing the loop matters
          here: you agreed to this block as a picture, and this is that picture again next to what
          you actually did with it. */}
      {(() => {
        const read = readBlock(block);
        if (!read) return null;
        return (
          <Card className="p-0 overflow-hidden mb-4">
            <CardHead title={read.splitName} right={read.weekSets + ' sets / wk'} />
            <div className="p-3.5">
              <div className="text-[11px] mb-3 leading-snug" style={{ color: 'var(--muted)' }}>What you signed up for, {block.weeks} {block.weeks === 1 ? 'week' : 'weeks'} ago.</div>
              <MesoGrid weeks={read.weeks} sessions={read.sessions} />
            </div>
          </Card>
        );
      })()}

      <Card className="p-4 mb-4">
        <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--muted)' }}>What you actually trained</div>
        <div className="text-[11px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>Average sets a week, from the sessions you logged rather than the ones we wrote down.</div>
        <CoverageBars coverage={review.coverage} />
      </Card>

      {prose && <BuddySays db={db}>{prose}</BuddySays>}
      {!prose && (
        <Btn kind="ghost" onClick={writeUp} disabled={busy} className="w-full mb-4">
          {busy ? 'Writing...' : 'Read it back to me' + (isPremium ? ' · ' + buddyName(db) : tasteSuffix('block_review'))}
        </Btn>
      )}

      {/* One way on, not two. "Build a new one" threw the plan away and generated a fresh block,
          which is the wrong answer for anyone who imported a coach's programme, liked it, and wants
          another run with what stalled changed - and it is also what "Run this again" already is:
          RerunScreen keeps every movement that worked, offers a change only where the evidence says
          so, and now learns your landmarks the same way this button used to. Nothing this page could
          do is left on the path fewer people were taking. */}
      <StickyAction>
        <Btn className="w-full" onClick={() => onRerun(block.id)}>Run it again ›</Btn>
        {onProgrammes && (
          <button onClick={onProgrammes} className="w-full text-[13px] mt-1" style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>
            Or pick another programme
          </button>
        )}
      </StickyAction>
    </div>
  );
}

// ---- running the same block again ---------------------------------------------------------------
// The three tones a verdict comes in, and the words that go with them. Same grammar as the deload
// advice on the screen before this one, deliberately: somebody has just read "Straight on / Your
// call / Take a lighter week" and should not have to learn a second scale a tap later.
const ROTATE_TONE = {
  rotate: { label: 'Worth changing', color: 'var(--warn)' },
  'your-call': { label: 'Your call', color: 'var(--muted)' },
  keep: { label: 'Keep it', color: 'var(--good)' },
};
const ROLE_LABEL = { anchor: 'Anchor lift', main: 'Main lift', accessory: 'Accessory' };

// One movement, its verdict, the evidence behind it, and what it could become.
function RotationCard({ lift, on, chosen, onToggle, onPick, muted }) {
  const tone = ROTATE_TONE[lift.verdict] || ROTATE_TONE.keep;
  return (
    <Card className="p-4 mb-3" style={{ opacity: muted && !on ? 0.62 : 1 }}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          {/* Once it is switched on, the label has to say what is HAPPENING. It read "Keep it" over a
              card showing an arrow to a replacement, which is the app disagreeing with itself. */}
          <div className="pf text-[11px] uppercase mb-2" style={{ color: on ? 'var(--accent-ink)' : tone.color }}>
            {on ? 'Changing' : tone.label} &middot; {ROLE_LABEL[lift.role]}{lift.dayName ? ' · ' + lift.dayName : ''}
          </div>
          <div className="text-[13.5px] font-semibold leading-tight">
            {on && chosen ? <span>{lift.name} &rarr; {chosen.name}</span> : <span>{lift.name}</span>}
          </div>
        </div>
        <button onClick={onToggle} disabled={!lift.candidates.length}
          className="pf text-[11px] px-3 py-2 shrink-0 hit"
          style={{
            background: on ? 'var(--accent)' : 'var(--surface3)',
            color: on ? 'var(--on-accent)' : 'var(--muted)',
            border: '2px solid var(--border)', opacity: lift.candidates.length ? 1 : 0.4,
          }}>
          {on ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* The evidence, not a verdict on its own. Somebody turning a rotation down is entitled to see
          exactly what the app thought it knew. */}
      {lift.reasons.length > 0 && (
        <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
          {/* The two that carried the verdict, not all of them. They are pushed in weight order, and
              four sentences of hedging on a movement nobody is changing is a card people stop reading. */}
          {lift.reasons.slice(0, 2).map(r => r.text).join(' ')}
        </div>
      )}

      {on && (lift.candidates || []).length > 1 && (
        <div className="flex gap-2 flex-wrap mt-3">
          {lift.candidates.map(c => {
            const picked = chosen && chosen.id === c.id;
            return (
              <button key={c.id} onClick={() => onPick(c)} className="pixel-box px-2 py-2 text-[11px] text-left hit"
                style={{ background: picked ? 'var(--good)' : 'var(--surface2)', color: picked ? '#05140a' : 'var(--text2)' }}>
                {c.name}
              </button>
            );
          })}
        </div>
      )}
      {on && chosen && chosen.note && (
        <div className="text-[11px] leading-snug mt-2" style={{ color: 'var(--muted)' }}>{chosen.note}</div>
      )}
      {/* What it costs, said once, where the decision is being made rather than in a help screen
          nobody opens. Only on the lifts where the cost is real. */}
      {on && lift.cost && (
        <div className="pixel-box p-2.5 mt-3" style={{ background: 'var(--surface3)', boxShadow: 'none' }}>
          <div className="text-[11px] leading-snug" style={{ color: 'var(--text2)' }}>{lift.cost}</div>
        </div>
      )}
    </Card>
  );
}

// Every proposal Training.rerunPlan made, each with the reason it was made and a switch. Nothing is
// applied until you say so, and what you turn down survives exactly as your coach wrote it. The
// engine decides WHAT to propose; this screen only decides what you accepted.
//
// Movements are the rotation engine's business and volume is rerunPlan's, which is why the two lists
// are drawn separately from two calls. They used to be one list of "swaps", and it could not answer
// the question people actually arrive with: not "what does the app want to change" but "I have run
// this incline dumbbell press for three blocks, what else could it be?". Every movement in the block
// is therefore listed and switchable, with the engine's opinion attached rather than in charge.
function RerunScreen({ db, update, showToast, blockId, onBack, onDraft }) {
  useBackClose(onBack);
  const t = tdb(db);
  const block = t.blocks.filter(b => b.id === blockId)[0];
  // Judged against the landmarks of the style THIS block is written for, not whatever the wizard
  // was last set to: six sets of chest is a thin week on one model and a complete one on the other.
  // Read AFTER the block it is reading from: this line used to sit above it and threw on every
  // visit, which is a whole screen dying to a two-line reorder.
  const targets = trainTargets(db, block ? block.style : undefined);
  const gym = currentGym(db);
  const kit = gym ? Training.gymEquipment(gym) : null;
  const plan = useMemo(() => (block ? Training.rerunPlan(block, t.logs, targets, t.custom) : null), [blockId]);
  const rot = useMemo(() => (block ? Training.rotationPlan(block, t.logs, targets, {
    custom: t.custom, equipment: kit, dislikes: t.prefs.dislikes,
    bench: !gym || gym.bench !== false, bar: !gym || gym.pullupBar !== false,
  }) : null), [blockId]);
  const [off, setOff] = useState({});          // volume proposals turned down, by index
  const [swaps, setSwaps] = useState(null);     // rotation choices, by exerciseId
  const [showAll, setShowAll] = useState(false);
  const [expandedKeep, setExpandedKeep] = useState({});  // "keep as-is" rows opened out to the full card

  // The engine's answer is the starting position, not the state: seed once, then it is yours.
  const chosen = swaps || (rot ? rot.lifts.reduce((a, l) => {
    if (l.on && l.candidates.length) a[l.exerciseId] = l.candidates[0];
    return a;
  }, {}) : {});
  const setChosen = (fn) => setSwaps(s => fn(s || chosen));

  if (!block || !plan || !rot) {
    return (
      <div className="fade-in">
        <SubHeader back={onBack} backLabel="Back" title="Programme" />
        <div className="text-[13px]">That programme is not here any more.</div>
      </div>
    );
  }

  // rerunPlan still owns the volume decisions. Its own swap proposals are dropped here because the
  // rotation list below covers the same ground with the whole block in view rather than only the
  // lifts that stalled.
  const volume = plan.changes.filter(c => c.kind === 'sets' || c.kind === 'add');
  const rotations = Object.keys(chosen).map(id => {
    const lift = rot.lifts.filter(l => l.exerciseId === id)[0];
    return lift ? { day: lift.day, index: lift.index, from: id, to: chosen[id].id } : null;
  }).filter(Boolean);
  const acceptedVolume = volume.map((c, i) => ({ c, i })).filter(x => !off[x.i]).map(x => x.c);
  const changeCount = rotations.length + acceptedVolume.length;

  // Worth a decision now; everything else is a keystroke away rather than gone. "Any movement, if
  // you want to" is the whole point, so nothing is hidden, only folded.
  const upFront = rot.lifts.filter(l => l.verdict !== 'keep' || chosen[l.exerciseId]);
  const rest = rot.lifts.filter(l => upFront.indexOf(l) === -1);

  function toggle(lift) {
    if (!lift.candidates.length) return;
    setChosen(c => {
      const next = Object.assign({}, c);
      if (next[lift.exerciseId]) delete next[lift.exerciseId];
      else next[lift.exerciseId] = lift.candidates[0];
      return next;
    });
  }

  function build() {
    // What the block just taught about your own recovery, merged into the shared landmarks table
    // before the next block is built off it. This used to live only in the OTHER way out of "How it
    // went", which meant choosing "run it again" - the answer most people actually want - quietly
    // skipped the learning. One button now, so it cannot be skipped by picking the popular option.
    const learned = Training.targetChanges(targets, Training.tuneTargets(targets, plan.review, { style: block.style }));
    if (Object.keys(learned).length) {
      trainUpdate(update, (tr) => {
        const key = Training.styleOf(block.style).toFailure ? 'volumeTargetsMinmax' : 'volumeTargets';
        tr[key] = Object.assign({}, tr[key] || {}, learned);
      });
    }
    const out = Training.applyRotation(block, rotations, {
      targets: targets, custom: t.custom, startISO: Store.todayISO(), also: acceptedVolume,
    });
    // The lineage is what keeps a rotated lift's history readable as one run instead of two stubs,
    // so it is written whether or not the draft is ever started: it describes a decision that was
    // made, and the block it belongs to carries its own id.
    if (out.rotations.length) trainUpdate(update, (tr) => { tr.rotations = (tr.rotations || []).concat(out.rotations); });
    onDraft(out.block);
  }

  const LABEL = { sets: 'More work', add: 'Missing' };
  return (
    <div className="fade-in pb-2">
      <SubHeader back={onBack} backLabel="How it went" title="Run it again" />
      <div className="text-[12px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>{rot.headline}</div>

      {/* The block you are about to run, drawn, before the list of individual changes. The screen
          was a column of swap decisions with no sense of the whole, so you were agreeing to changes
          without seeing the thing they add up to. */}
      {(() => {
        const read = readBlock(block);
        if (!read) return null;
        return (
          <Card className="p-0 overflow-hidden mb-4">
            <CardHead title={read.splitName} right={read.weekSets + ' sets / wk'} />
            <div className="p-3.5"><MesoGrid weeks={read.weeks} sessions={read.sessions} /></div>
          </Card>
        );
      })()}

      {/* Grouped by what the numbers say: the movements worth a decision get the full card,
          everything that earned its place is a row you skim in one line. Both had the same visual
          weight before, which is how thirty-four identical cards happened. */}
      {upFront.length > 0 && (
        <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--accent-ink)' }}>Worth a change · {upFront.length}</div>
      )}
      {upFront.map(l => (
        <RotationCard key={l.exerciseId + '_' + l.day + '_' + l.index} lift={l} on={!!chosen[l.exerciseId]}
          chosen={chosen[l.exerciseId]} onToggle={() => toggle(l)}
          onPick={(c) => setChosen(x => Object.assign({}, x, { [l.exerciseId]: c }))} />
      ))}

      {/* Rotating everything at once is the failure mode the research actually names, so the count is
          said out loud rather than enforced silently. */}
      {rotations.length > (rot.caps.main + rot.caps.accessory) && (
        <Card className="p-4 mb-3" style={{ background: 'color-mix(in srgb, var(--warn) 12%, var(--surface2))' }}>
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--warn)' }}>That is a lot at once</div>
          <div className="text-[12px] leading-snug" style={{ color: 'var(--text2)' }}>
            You are changing {rotations.length} movements. Nothing stops you, but a block where most of
            it is new is a block you cannot compare to this one, and none of what happens can be pinned
            on any one change.
          </div>
        </Card>
      )}

      {/* Everything that earned its place, one line each rather than a dozen near-identical cards
          all saying "nothing to say it has stopped working yet". Any of them is still one tap from
          the full card, because "not that one, THAT one" is a real thing to want even from a lift
          that is doing fine. Three shown, which is enough to prove the list is honest. */}
      {rest.length > 0 && (
        <Card className="p-0 overflow-hidden mb-3">
          <CardHead title="Keep as-is" right={String(rest.length)} />
          {(showAll ? rest : rest.slice(0, 3)).map(l => {
            const key = l.exerciseId + '_' + l.day + '_' + l.index;
            if (expandedKeep[key]) {
              return (
                <div key={key} className="p-3.5" style={{ borderTop: '2px solid var(--border)' }}>
                  <RotationCard lift={l} on={!!chosen[l.exerciseId]} chosen={chosen[l.exerciseId]}
                    onToggle={() => toggle(l)} onPick={(c) => setChosen(x => Object.assign({}, x, { [l.exerciseId]: c }))} />
                </div>
              );
            }
            return (
              <button key={key} onClick={() => setExpandedKeep(x => Object.assign({}, x, { [key]: true }))}
                className="w-full text-left px-3.5 py-3 flex items-center justify-between gap-3" style={{ borderTop: '2px solid var(--border)' }}>
                <span className="text-[13px] font-semibold truncate">{l.name}</span>
                <span className="pf text-[11px] uppercase shrink-0" style={{ color: l.deltaPct > 1 ? 'var(--good-ink)' : 'var(--accent-ink)' }}>
                  {l.deltaPct > 1 ? 'trend ↗' : 'swap ›'}
                </span>
              </button>
            );
          })}
          {rest.length > 3 && (
            <button onClick={() => setShowAll(v => !v)} className="w-full text-left px-3.5 py-3 text-[12px]"
              style={{ borderTop: '2px solid var(--border)', color: 'var(--accent-ink)' }}>
              {showAll ? 'Show fewer' : '+ ' + (rest.length - 3) + ' more, all readable · show ›'}
            </button>
          )}
        </Card>
      )}

      {volume.length > 0 && (
        <div className="pf text-[11px] uppercase mb-2 mt-5" style={{ color: 'var(--accent-ink)' }}>How much</div>
      )}
      {volume.map((c, i) => {
        const isOff = !!off[i];
        return (
          <Card key={i} className="p-4 mb-3" style={{ opacity: isOff ? 0.5 : 1 }}>
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="pf text-[11px] uppercase mb-2" style={{ color: c.kind === 'add' ? 'var(--warn)' : 'var(--accent-ink)' }}>
                  {LABEL[c.kind]}{c.dayName ? ' · ' + c.dayName : ''}
                </div>
                <div className="text-[13.5px] font-semibold leading-tight">
                  {c.kind === 'sets' && <span>{c.fromName}, {c.from} to {c.to} sets</span>}
                  {c.kind === 'add' && <span>Add {c.toName}, {c.sets} sets</span>}
                </div>
              </div>
              <button onClick={() => setOff(o => Object.assign({}, o, { [i]: !isOff }))}
                className="pf text-[11px] px-3 py-2 shrink-0 hit"
                style={{ background: isOff ? 'var(--surface3)' : 'var(--accent)', color: isOff ? 'var(--muted)' : 'var(--on-accent)', border: '2px solid var(--border)' }}>
                {isOff ? 'OFF' : 'ON'}
              </button>
            </div>
            <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>{c.why}</div>
          </Card>
        );
      })}

      <StickyAction>
        <button onClick={build} className="pixel-btn w-full h-14 font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
          Build it{changeCount ? ' with ' + changeCount + ' change' + (changeCount === 1 ? '' : 's') : ' unchanged'}
        </button>
      </StickyAction>
    </div>
  );
}

// Has sleep been short lately? Feeds the deload decision, because the same block costs more on
// five hours a night. Uses the sleep the app already syncs; absent data simply does not vote.
function recentSleepShort(db) {
  const sleep = db.sleep || {};
  const keys = Object.keys(sleep).sort().slice(-10);
  const mins = keys.map(k => (sleep[k] || {}).min).filter(m => m > 0);
  if (mins.length < 5) return false;
  return (mins.reduce((a, b) => a + b, 0) / mins.length) < 390;   // under 6.5 hours on average
}

// ---- history ------------------------------------------------------------------------------------
// Rebuilt around the question people actually come here with: "what's my best on X?"
//
// It used to open on a wall of every session ever, with the records buried in a list above them.
// That is the wrong default: session-by-session browsing is something you do occasionally, looking
// up a lift is something you do standing in front of a rack. So a search box comes first, every
// movement you have ever trained is one keystroke away with its best beside it, and the sessions
// list is the second tab rather than the whole page.
/* ---- HISTORY -------------------------------------------------------------------------------------
 * "What did I actually do?" - and nothing else.
 *
 * It used to be two screens under one title. The first tab listed every movement with its best,
 * which is a PROGRESS question, and the second listed sessions. Two different questions wearing one
 * name is why it was hard to navigate: whichever tab you landed on was the wrong one half the time,
 * and neither could be made good without making the other worse. The bests have gone to Progress.
 *
 * The sessions themselves were N separately framed cards, each with its own offset shadow - the box
 * soup the design system exists to prevent, and the same fault this screen was already fixed for
 * once on its other tab. One panel per week, ruled rows inside it.
 */
function TrainHistory({ db, update, onBack, onOpenExercise, onOpenSession, onTab, onImport }) {
  useBackClose(onBack);
  const t = tdb(db);
  const units = t.prefs.units;
  const today = Store.todayISO();
  const [q, setQ] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [limit, setLimit] = useState(6);
  const [twinsOpen, setTwinsOpen] = useState(false);
  const twins = t.custom.length > 1 ? twinPairs(t) : [];
  // A cell in the calendar takes you to that day: older weeks than the list is showing are opened
  // first, and the scroll waits for them to exist.
  const pickDay = (iso) => {
    setLimit(1000);
    setTimeout(() => {
      try { const el = document.getElementById('hist-' + iso); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); } catch (_) { /* never fatal */ }
    }, 60);
  };

  const prsBySession = {};
  t.logs.forEach(l => { const p = Training.prsInLog(t.logs, l); if (p.length) prsBySession[l.id] = p; });

  const needle = q.trim().toLowerCase();
  // Searched by session name OR by something you lifted in it, because both are how people look for
  // a session: "that leg day" and "the last time I benched" are the same request.
  const logs = t.logs.slice()
    .filter(l => {
      if (!needle) return true;
      if (String(l.name || '').toLowerCase().indexOf(needle) !== -1) return true;
      return (l.sets || []).some(x => x.done && String((Training.byId(x.exerciseId, t.custom) || {}).name || '').toLowerCase().indexOf(needle) !== -1);
    })
    .sort((a, b) => (a.dateISO < b.dateISO ? 1 : -1));

  /* Grouped by the week it happened in. A flat list of every session you have ever done is a wall,
     and the unit people actually think in is the week - "did I get four in last week" is the
     question, not "what was my 31st most recent session". */
  const weekStart = (iso) => {
    const d = new Date(Date.parse(iso + 'T00:00:00Z'));
    const dow = (d.getUTCDay() + 6) % 7;          // Monday-first, like every dayOfWeek in this module
    return new Date(d.getTime() - dow * 86400000).toISOString().slice(0, 10);
  };
  const thisWeek = weekStart(today);
  const groups = [];
  logs.forEach(l => {
    const k = weekStart(l.dateISO);
    let g = groups.filter(x => x.key === k)[0];
    if (!g) { g = { key: k, logs: [] }; groups.push(g); }
    g.logs.push(l);
  });
  const weekLabel = (k) => {
    if (k === thisWeek) return 'This week';
    const days = Math.round((Date.parse(thisWeek) - Date.parse(k)) / 86400000);
    if (days === 7) return 'Last week';
    const d = new Date(Date.parse(k + 'T00:00:00Z'));
    return 'Week of ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
  };
  const shown = groups.slice(0, limit);
  // The first session of each day carries the anchor the calendar scrolls to.
  const firstOfDay = {};
  logs.forEach(l => { if (!firstOfDay[l.dateISO]) firstOfDay[l.dateISO] = l.id; });

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title="History" />
      {/* 35-reset: History and Progress are one place - sessions, or each lift's trend. */}
      {onTab && <div className="mb-4"><Seg value="sessions" onChange={onTab} options={[{ v: 'sessions', l: 'Sessions' }, { v: 'lifts', l: 'Lifts' }]} /></div>}

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search a session or a movement"
        className="w-full pixel-box px-3 h-12 text-[14px] mb-4" style={{ background: 'var(--surface2)', color: 'var(--text)' }} />
      {t.logs.length > 0 && !needle && <TrainingCalendar logs={t.logs} today={today} onPick={pickDay} />}
      {twins.length > 0 && !needle && (
        <div className="mb-4">
          <Row title={twins.length + (twins.length === 1 ? ' machine looks' : ' machines look') + ' saved twice'}
            sub="Merge them so the history sits in one place" onClick={() => setTwinsOpen(true)} />
        </div>
      )}
      {twinsOpen && <TwinsSheet db={db} update={update} onClose={() => setTwinsOpen(false)} />}

      {t.logs.length === 0 && (
        <Card className="p-4">
          <div className="text-[13px] mb-1">Nothing logged yet.</div>
          <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>Your first session will show up here.</div>
        </Card>
      )}
      {t.logs.length < 5 && onImport && (
        <div className="mb-4"><Row title="Bring your history" sub="From Strong, Hevy or FitNotes, so your records start from what you have lifted" onClick={onImport} /></div>
      )}

      {t.logs.length > 0 && logs.length === 0 && (
        <div className="text-[12.5px] py-6 text-center" style={{ color: 'var(--muted)' }}>
          Nothing matching "{q.trim()}".
        </div>
      )}

      {shown.map(g => (
        <Card key={g.key} className="p-0 mb-4 overflow-hidden">
          <CardHead title={weekLabel(g.key)} right={g.logs.length + (g.logs.length === 1 ? ' session' : ' sessions')} />
          {g.logs.map((l, i) => {
            const done = (l.sets || []).filter(x => x.done).length;
            const live = liveLog(l, today);
            const sessionPRs = prsBySession[l.id] || [];
            const d = new Date(Date.parse(l.dateISO + 'T00:00:00Z'));
            return (
              <button key={l.id} id={firstOfDay[l.dateISO] === l.id ? 'hist-' + l.dateISO : undefined} onClick={() => onOpenSession && onOpenSession(l)}
                className="w-full text-left px-3 py-3 flex items-start gap-3"
                style={i ? { borderTop: '2px solid var(--track)' } : null}>
                <span className="shrink-0 text-center" style={{ width: 34 }}>
                  <span className="block pf text-[11px] uppercase" style={{ color: 'var(--muted2)' }}>{WEEKDAYS[(d.getUTCDay() + 6) % 7]}</span>
                  <span className="block pf text-[13px] tnum" style={{ color: 'var(--text2)' }}>{d.getUTCDate()}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold leading-tight truncate">{(l.name || 'Session').split(' - ')[0]}</span>
                  <span className="block text-[12px] tnum mt-0.5" style={{ color: 'var(--muted)' }}>
                    {done} {done === 1 ? 'set' : 'sets'} · {fmtTonnage(Training.tonnage(l), units)} moved
                    {live && <span style={{ color: 'var(--warn-ink)' }}> · still open</span>}
                  </span>
                  {/* A record is the part of a session worth spotting from a scroll, so it is named
                      rather than counted. "1 PB" is a badge; "heaviest ever on incline press" is the
                      thing you would tell somebody. */}
                  {sessionPRs.length > 0 && (
                    <span className="block text-[11px] mt-1 leading-snug" style={{ color: 'var(--good-ink)' }}>
                      {sessionPRs.slice(0, 2).map((pr, pi) => {
                        const e = Training.byId(pr.exerciseId, t.custom);
                        return (e ? e.name : pr.exerciseId) + ', ' + pr.label.toLowerCase();
                      }).join(' · ')}
                      {sessionPRs.length > 2 ? ' · and ' + (sessionPRs.length - 2) + ' more' : ''}
                    </span>
                  )}
                </span>
                <Icon.chevron width="12" height="12" style={{ color: 'var(--muted2)', flexShrink: 0, marginTop: 5 }} />
              </button>
            );
          })}
        </Card>
      ))}

      {groups.length > limit && (
        <button onClick={() => setLimit(l => l + 12)} className="pixel-box w-full h-12 text-[12.5px] mb-4" style={{ background: 'var(--surface2)' }}>
          Show earlier weeks
        </button>
      )}

      {confirm && <ConfirmDialog title="Delete this session?" body="It comes out of your volume and your records too."
        onConfirm={() => trainUpdate(update, (tr, d) => { tr.logs = tr.logs.filter(x => x.id !== confirm); tombstone(d, [confirm]); })}
        onClose={() => setConfirm(null)} />}
    </div>
  );
}

// Twelve weeks of training days, Monday to Sunday down the side, oldest week on the left. A cell is
// darker the more hard sets that day held; a tap goes to that day in the list below. Twelve weeks is
// what fits a phone with a gutter; older history is still in the list.
function TrainingCalendar({ logs, today, onPick }) {
  const totals = Training.dayTotals(logs);
  const [sel, setSel] = useState(null);
  const day = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const dow = (new Date(Date.parse(today + 'T00:00:00Z')).getUTCDay() + 6) % 7;     // Monday = 0
  const thisMonday = day(today, -dow);
  const weeks = Array.from({ length: 12 }, (_, w) => day(thisMonday, (w - 11) * 7));
  const level = (n) => (n >= 21 ? 3 : n >= 11 ? 2 : 1);
  const trained = weeks.reduce((a, mon) => a + Array.from({ length: 7 }, (_, d) => totals[day(mon, d)] ? 1 : 0).reduce((x, y) => x + y, 0), 0);
  const long = (iso) => { const d = new Date(Date.parse(iso + 'T00:00:00Z')); return WEEKDAYS_FULL[(d.getUTCDay() + 6) % 7] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; };
  const cellBase = { aspectRatio: '1 / 1', minHeight: 0, padding: 0, border: 0 };
  return (
    <div className="mb-4">
      <div className="text-[13px] mb-2" style={{ color: 'var(--muted)' }}>{trained} {trained === 1 ? 'day' : 'days'} trained in the last 12 weeks</div>
      <div role="group" aria-label="Training days, last twelve weeks" className="grid gap-[3px]"
        style={{ gridTemplateColumns: 'repeat(12, minmax(0, 1fr))' }}>
        {[0, 1, 2, 3, 4, 5, 6].map(d => weeks.map(mon => {
          const iso = day(mon, d), tot = totals[iso];
          // A day with nothing on it is a blank square, not a control: eighty-four tab stops to
          // reach the dozen that lead anywhere would be eighty-four small lies.
          if (!tot) return <span key={iso} aria-hidden="true" style={Object.assign({}, cellBase, { background: 'var(--track)', opacity: iso > today ? 0.3 : 1 })} />;
          return (
            <button key={iso} onClick={() => { setSel(iso); onPick && onPick(iso); }}
              aria-label={iso + ': ' + tot.sets + ' sets'} aria-pressed={sel === iso}
              style={Object.assign({}, cellBase, { background: 'var(--accent)', opacity: [1, 0.4, 0.7, 1][level(tot.sets)],
                boxShadow: sel === iso ? '0 0 0 2px var(--text)' : 'none' })} />
          );
        }))}
      </div>
      <div className="text-[12px] mt-2 tnum" style={{ color: sel ? 'var(--text2)' : 'var(--muted2)', minHeight: 18 }}>
        {sel && totals[sel]
          ? long(sel) + ': ' + totals[sel].sets + (totals[sel].sets === 1 ? ' set' : ' sets') + (totals[sel].tonnage ? ' · ' + fmtTonnage(totals[sel].tonnage, 'kg') + ' moved' : '')
          : 'Tap a day to jump to it.'}
      </div>
    </div>
  );
}

// ---- bringing your history from another app ----------------------------------------------------
// One screen, four questions in the order they matter: which file, what unit it counts in, how far
// back to read, and what to do with the names it could not place. Nothing is written until the last
// button, and the sessions it adds sit beside yours without touching them.
const IMPORT_SPANS = [
  { v: 'half', l: '6 months', days: 183 }, { v: 'year', l: '1 year', days: 365 },
  { v: 'two', l: '2 years', days: 730 }, { v: 'all', l: 'All', days: 0 },
];
function HistoryImport({ db, update, showToast, onBack, onDone }) {
  useBackClose(onBack);
  const t = tdb(db);
  const [text, setText] = useState(null);
  const [units, setUnits] = useState(null);
  const [span, setSpan] = useState('year');
  const [map, setMap] = useState({});
  const [mint, setMint] = useState(true);
  const [pickFor, setPickFor] = useState(null);
  const [err, setErr] = useState(null);
  const days = (IMPORT_SPANS.filter(x => x.v === span)[0] || {}).days;
  const sinceISO = days ? new Date(Date.parse(Store.todayISO() + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10) : null;
  const res = useMemo(() => (text ? Training.historyFromCsv(text, { units: units, map: map, sinceISO: sinceISO, custom: t.custom }) : null),
    [text, units, map, sinceISO, t.custom]);
  async function choose(file) {
    if (!file) return;
    setErr(null);
    try { setText(await file.text()); setMap({}); setUnits(null); } catch (e) { setErr('That file could not be read.'); }
  }
  // What will actually go in. Names that are only a close match are saved as variations of that match
  // when the switch is on, so for counting they stand in as the match.
  const projected = useMemo(() => {
    if (!res || !res.ok || res.needsUnits) return res;
    if (!mint) return res;
    const standIn = {};
    res.unplaced.forEach(p => { if (map[p.name] === undefined && p.suggest) standIn[p.name] = p.suggest; });
    if (!Object.keys(standIn).length) return res;
    return Training.historyFromCsv(text, { units: units, map: Object.assign({}, standIn, map), sinceISO: sinceISO, custom: t.custom });
  }, [res, mint, map, text, units, sinceISO, t.custom]);
  const mb = projected && projected.ok ? projected.bytes / 1048576 : 0;
  const tooBig = mb > 3;
  const fmt = (iso) => { const d = new Date(Date.parse(iso + 'T00:00:00Z')); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  function commit() {
    let made = {}, added = 0;
    trainUpdate(update, (tr) => {
      // Names the library only half recognised become movements of their own, each one a variation of
      // its closest match, so they inherit what that trains. Checked for twins first, so importing
      // does not mint a second copy of a machine you already have.
      if (mint) {
        res.unplaced.forEach(p => {
          if (map[p.name] !== undefined || !p.suggest) return;
          const cand = { name: p.name, variantOf: p.suggest, brand: Training.splitBrand(p.name).brand };
          const dup = Training.findDuplicate(cand, tr.custom);
          if (dup) { made[p.name] = dup.id; return; }
          const sd = Training.variationOf(p.suggest, p.name, tr.custom);
          if (!sd) return;
          const id = 'cu_' + trainUid();
          tr.custom.push(Object.assign({ id: id, custom: true, variantOf: p.suggest, primary: sd.primary, secondary: sd.secondary,
            equipment: sd.equipment, pattern: sd.pattern, profile: sd.profile, name: p.name.trim() }, cand.brand ? { brand: cand.brand } : null));
          made[p.name] = id;
        });
      }
      const final = Training.historyFromCsv(text, { units: units, map: Object.assign({}, made, map), sinceISO: sinceISO, custom: tr.custom });
      added = Training.addImportedLogs(tr, final.logs);
    });
    showToast && showToast(added ? 'Added ' + added + ' session' + (added === 1 ? '' : 's') + ' to your history.' : 'Nothing new to add. Those sessions are already here.');
    onDone && onDone();
  }
  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title="Bring your history" />
      <div className="text-[13px] mb-4" style={{ color: 'var(--muted)' }}>
        Export your sets from Strong, Hevy or FitNotes as a CSV and pick the file here. Your records, charts and next weights
        then start from what you have already lifted, not from nothing. It is read on this phone and nothing leaves it.
      </div>
      <label className="block mb-4">
        <span className="ms-chip" style={{ cursor: 'pointer' }}>{text ? 'Choose a different file' : 'Choose a file'}</span>
        <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="hidden" onChange={e => choose(e.target.files && e.target.files[0])} />
      </label>
      {err && <div className="text-[13px] mb-4" style={{ color: 'var(--danger-ink)' }}>{err}</div>}
      {res && !res.ok && <div className="text-[13px] mb-4" style={{ color: 'var(--danger-ink)' }}>{res.reason}</div>}
      {res && res.ok && (
        <>
          <Section title={res.format + ' export'}>
            <Row title={res.sessions + ' session' + (res.sessions === 1 ? '' : 's') + ', ' + res.sets + ' sets'} sub={fmt(res.from) + ' to ' + fmt(res.to)} />
          </Section>
          {res.needsUnits && (
            <Field label="Which unit are the weights in?" hint={res.format + ' does not say in the file. Check the app it came from.'}>
              <Seg value={units} onChange={setUnits} options={[{ v: 'kg', l: 'Kilograms' }, { v: 'lb', l: 'Pounds' }]} />
            </Field>
          )}
          <Field label="How far back" hint={res.skipped.old ? res.skipped.old + ' older sets are left out.' : 'Older sessions make your data bigger and slower to sync.'}>
            <Seg value={span} onChange={setSpan} options={IMPORT_SPANS.map(x => ({ v: x.v, l: x.l }))} />
          </Field>
          {!res.needsUnits && res.unplaced.length > 0 && (
            <Section title={res.unplaced.length + (res.unplaced.length === 1 ? ' name' : ' names') + ' to check'}>
              {res.unplaced.map(p => (
                <Row key={p.name} title={p.name}
                  sub={p.sets + ' sets · ' + (p.suggest ? 'closest is ' + (Training.byId(p.suggest, t.custom) || {}).name : 'no close match')}
                  onClick={() => setPickFor(p.name)}
                  trailing={<button className="px-3 text-[13px]" style={{ minHeight: 44, color: 'var(--link)', fontWeight: 600 }}
                    onClick={() => setMap(Object.assign({}, map, { [p.name]: null }))}>Skip</button>} />
              ))}
            </Section>
          )}
          {!res.needsUnits && res.names.some(p => p.how === 'skip') && (
            <div className="text-[12px] mb-4" style={{ color: 'var(--muted)' }}>
              {res.names.filter(p => p.how === 'skip').length} skipped. <button className="underline" onClick={() => setMap({})}>Put them back</button>
            </div>
          )}
          {!res.needsUnits && res.unplaced.some(p => p.suggest) && (
            <RowToggle label="Save the rest as your own movements" on={mint} onClick={() => setMint(!mint)} />
          )}
          {!res.needsUnits && res.unplaced.length > 0 && (
            <div className="text-[12px] mb-4" style={{ color: 'var(--muted)' }}>
              A name with a close match is saved as a variation of it, so it knows what it trains. A name with no match at all is left out unless you pick a movement for it.
            </div>
          )}
          {res.skipped.cardio > 0 && <div className="text-[12px] mb-2" style={{ color: 'var(--muted)' }}>{res.skipped.cardio} cardio rows are not brought across.</div>}
          {!res.needsUnits && (
            <div className="text-[12px] mb-4" style={{ color: tooBig ? 'var(--danger-ink)' : 'var(--muted)' }}>
              {tooBig ? 'That is about ' + mb.toFixed(1) + ' MB, which is too much to keep in sync. Choose a shorter span.' : 'Adds about ' + Math.max(1, Math.round(projected.bytes / 1024)) + ' KB to your data.'}
            </div>
          )}
          <Btn onClick={commit} disabled={res.needsUnits || tooBig || !projected.logs.length}>
            {res.needsUnits ? 'Pick a unit first' : 'Add ' + projected.logs.length + ' session' + (projected.logs.length === 1 ? '' : 's')}
          </Btn>
        </>
      )}
      {pickFor && <ExercisePicker db={db} update={update} title={'What is ' + pickFor + '?'}
        onPick={(id) => { setMap(Object.assign({}, map, { [pickFor]: id })); setPickFor(null); }} onClose={() => setPickFor(null)} />}
    </div>
  );
}

// Folding one custom movement into another. The sets, the plan rows, the notes and the gym settings
// all move across, so the history sits in one place and the progress chart has the whole of it to
// draw. It is irreversible, so it says how much it is about to move before it does.
function setsOn(t, id) {
  return t.logs.reduce((n, l) => n + (l.sets || []).filter(s => s.exerciseId === id).length, 0);
}
function MergeSheet({ db, update, showToast, fromId, onClose, onMerged }) {
  const t = tdb(db);
  const from = Training.byId(fromId, t.custom);
  const [into, setInto] = useState(null);
  // The likeliest survivors first: another version of the same movement, then the same kit.
  const rank = (x) => (x.variantOf && x.variantOf === from.variantOf ? 0 : x.equipment === from.equipment ? 1 : 2);
  const others = t.custom.filter(x => x.id !== fromId).slice().sort((a, b) => rank(a) - rank(b));
  if (!from) return null;
  if (into) {
    const keep = Training.byId(into, t.custom);
    const n = setsOn(t, fromId);
    return (
      <ConfirmDialog title={'Merge into ' + (keep ? keep.name : 'it') + '?'}
        body={'Moves ' + n + (n === 1 ? ' set' : ' sets') + ' from ' + from.name + ' into ' + (keep ? keep.name : 'it') + ', and everything that mentions it. ' + from.name + ' is deleted. This cannot be undone.'}
        confirmLabel="Merge" confirmKind="primary"
        onConfirm={() => {
          trainUpdate(update, (tr, d) => { if (Training.mergeExercise(tr, fromId, into)) tombstone(d, [fromId]); });
          showToast && showToast(from.name + ' is now ' + (keep ? keep.name : 'one movement') + '.');
          onClose();
          onMerged && onMerged(into);
        }}
        onClose={() => setInto(null)} />
    );
  }
  return (
    <Sheet title="Merge into…" onClose={onClose}>
      <div className="text-[13px]" style={{ color: 'var(--muted)' }}>{from.name} goes into the one you pick.</div>
      <div className="flex flex-col">
        {others.map(x => (
          <Row key={x.id} title={x.name} sub={(x.brand ? x.brand + ' · ' : '') + setsOn(t, x.id) + ' sets logged'} onClick={() => setInto(x.id)} />
        ))}
      </div>
    </Sheet>
  );
}
// Pairs of custom movements that look like one machine saved twice.
function twinPairs(t) {
  const seen = {}, out = [];
  (t.custom || []).forEach(c => {
    const others = t.custom.filter(x => x.id !== c.id);
    const o = Training.findDuplicate({ id: c.id, name: c.name, variantOf: c.variantOf, brand: c.brand }, others);
    if (!o) return;
    const k = [c.id, o.id].sort().join('|');
    if (seen[k]) return;
    seen[k] = 1;
    // The one with the longer history survives.
    out.push(setsOn(t, o.id) > setsOn(t, c.id) ? { keep: o, drop: c } : { keep: c, drop: o });
  });
  return out;
}
function TwinsSheet({ db, update, onClose }) {
  const t = tdb(db);
  const pairs = twinPairs(t);
  return (
    <Sheet title="Saved twice" onClose={onClose}>
      <div className="text-[13px]" style={{ color: 'var(--muted)' }}>
        These look like the same machine under two names. Merging keeps the one with more history and moves the other's sets across.
      </div>
      {pairs.length === 0 && <div className="text-[13px]">Nothing left to merge.</div>}
      {pairs.map(p => (
        <SheetBox key={p.keep.id + p.drop.id} className="p-3">
          <div className="text-[13px]" style={{ fontWeight: 600 }}>{p.keep.name}</div>
          <div className="text-[12px] mb-2" style={{ color: 'var(--muted)' }}>
            and {p.drop.name} · {setsOn(t, p.keep.id)} + {setsOn(t, p.drop.id)} sets
          </div>
          <Btn kind="ghost" onClick={() => trainUpdate(update, (tr, d) => { if (Training.mergeExercise(tr, p.drop.id, p.keep.id)) tombstone(d, [p.drop.id]); })}>
            Merge into {p.keep.name}
          </Btn>
        </SheetBox>
      ))}
    </Sheet>
  );
}

// 45-charts: the lift chart. A line on a fitted axis, because strength moves a few per cent at a time
// and bars from zero drew 89 → 84 kg as flat. Squares are sessions; the best one on this movement is
// the screen's single gold mark. Sessions on an earlier movement (a rotation) stay grey and off the
// line: their loads are not comparable. Tap, drag or arrow keys read a session out in the strip.
function liftSeries(hist, exerciseId, measure) {
  return hist.map(h => ({ h, own: h.exerciseId === exerciseId, v: measure === 'volume' ? (+h.tonnage || 0) : measure === 'top' ? (+h.topWeight || 0) : Training.strengthOf(h) }))
    .filter(p => p.v > 0);
}
function LiftChart({ hist, exerciseId, measure, fmt, unit, readSet, axis = true }) {
  const [sel, setSel] = useState(null);
  const pts = liftSeries(hist, exerciseId, measure);
  const own = pts.filter(p => p.own);
  if (pts.length < 2 || !own.length) return null;
  const W = 320, H = 140, padL = axis ? 38 : 10, padR = 10, padT = 12, padB = 20;
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  if (hi - lo < hi * 0.04) { const m = (hi + lo) / 2; lo = m - hi * 0.02; hi = m + hi * 0.02; }
  const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
  const X = i => padL + (pts.length === 1 ? 0 : i * (W - padL - padR) / (pts.length - 1));
  const Y = v => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const bestV = Math.max(...own.map(p => p.v));
  const bestI = pts.findIndex(p => p.own && p.v === bestV);
  // Round gridlines (85, 90), not wherever 20% and 80% happen to fall.
  const raw = (hi - lo) / 3, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw) || 10 * mag;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const ownLine = pts.map((p, i) => p.own ? X(i).toFixed(1) + ',' + Y(p.v).toFixed(1) : null).filter(Boolean).join(' ');
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const months = [];
  pts.forEach((p, i) => { const m = MONTH[+p.h.dateISO.slice(5, 7) - 1]; if (!months.length || months[months.length - 1].m !== m) months.push({ m, i }); });
  const nearest = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W;
    let best = -1, bd = Infinity;
    pts.forEach((p, i) => { const d = Math.abs(X(i) - sx); if (d < bd) { bd = d; best = i; } });
    return bd < 24 ? best : -1;
  };
  function pick(e) { const i = nearest(e); setSel(i < 0 || sel === i ? null : i); }
  function scrub(e) { if (!e.buttons && e.pointerType !== 'touch') return; const i = nearest(e); if (i >= 0) setSel(i); }
  function key(e) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setSel(sel == null ? pts.length - 1 : Math.max(0, Math.min(pts.length - 1, sel + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Escape') setSel(null);
  }
  const s = sel != null && pts[sel] ? pts[sel] : null;
  const lastOwn = own[own.length - 1];
  const since = s && s.own && s !== lastOwn ? lastOwn.v - s.v : null;
  const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v));
  const grey = pts.some(p => !p.own) ? pts.find(p => !p.own).h.name : null;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H, cursor: 'pointer', touchAction: 'pan-y' }} onClick={pick} onPointerMove={scrub}
        tabIndex={0} onKeyDown={key} role="img" aria-label={'Chart of ' + pts.length + ' sessions. Use the arrow keys to read each session.'}>
        {axis && ticks.map((t, i) => <g key={i}>
          <line x1={padL} y1={Y(t)} x2={W - padR} y2={Y(t)} stroke="var(--hairline)" strokeWidth="1" />
          <text x={2} y={Y(t) + 4} fill="var(--muted)" fontSize="11">{fmt(t)}</text>
        </g>)}
        {s && <line x1={X(sel)} y1={padT - 4} x2={X(sel)} y2={H - padB + 2} stroke="var(--link)" strokeWidth="2" />}
        {ownLine.includes(' ') && <polyline points={ownLine} fill="none" stroke="var(--link)" strokeWidth="2" strokeLinejoin="round" />}
        {pts.map((p, i) => {
          const x = X(i), y = Y(p.v), isBest = i === bestI, isSel = i === sel;
          const z = isBest ? 10 : isSel ? 9 : 6;
          return <rect key={i} x={x - z / 2} y={y - z / 2} width={z} height={z}
            fill={isBest ? 'var(--accent)' : isSel ? 'var(--card)' : p.own ? 'var(--link)' : 'var(--surface3)'}
            stroke={isBest || isSel ? 'var(--text)' : p.own ? 'none' : 'var(--muted2)'} strokeWidth={isBest || isSel ? 2 : 1} />;
        })}
        {months.map((m, k) => <text key={k} x={X(m.i)} y={H - 4} fill="var(--muted)" fontSize="11" textAnchor={m.i === 0 ? 'start' : m.i === pts.length - 1 ? 'end' : 'middle'}>{m.m}</text>)}
      </svg>
      <ChartStrip title={s ? relativeDay(s.h.dateISO, Store.todayISO()) : null} fig={s && axis ? fmt(s.v) : null} unit={s && axis ? unit : null}>
        {s ? <span>
          {readSet(s.h)}{' '}
          {!s.own ? 'On ' + s.h.name.toLowerCase() + ', so not on the line.'
            : sel === bestI ? 'Your best so far.'
            : since != null && axis ? sgn(since) + ' ' + unit + ' since then.' : 'Your latest session.'}
        </span> : <span>
          The gold square is your best{grey ? ', grey ones were ' + grey.toLowerCase() : ''}. Tap or drag along the line to read any session.
        </span>}
      </ChartStrip>
    </div>
  );
}

function ExerciseDetail({ db, update, showToast, exerciseId, onBack, onMerged }) {
  useBackClose(onBack);
  const [merging, setMerging] = useState(false);
  const [liftMeasure, setLiftMeasure] = useState('main');
  const t = tdb(db);
  const units = t.prefs.units;
  const ex = Training.byId(exerciseId, t.custom);
  // What this movement's own machine shows, so a pin position is not printed as a weight.
  const spec = Training.loadSpecFor(exerciseId, { gym: currentGym(db), custom: t.custom, prefs: t.prefs });
  const pinned = spec.unit === 'pin';
  // The estimate is of the whole load, so it is never halved for plates on a side.
  const wholeSpec = Object.assign({}, spec, { perSide: false });
  // The whole run, across every movement this one was rotated into or out of. A rotation restarts
  // the load and nothing else, so a chart that restarts with it turns "I changed the implement" into
  // "I lost my progress", which is both untrue and the fastest way to stop anybody ever rotating
  // anything. Where nothing was ever rotated this is exactly exerciseHistory, so nothing changes for
  // the movements it does not apply to.
  const hist = Training.familyHistory(t.logs, exerciseId, t.custom, t.rotations);
  // Judged on this movement alone, though: a stall is about whether THIS lift is moving, and the
  // sessions before the change were a different exercise.
  const own = hist.filter(h => h.exerciseId === exerciseId);
  const stall = Training.detectStall(own);
  const max = Math.max.apply(null, hist.map(Training.strengthOf).concat([1]));
  // Most sessions with nothing inside twelve reps: there is no honest 1RM to draw, so it draws the best set.
  const bestSetView = hist.filter(h => h.e1rm > 0).length * 2 < hist.length;
  const cameFrom = hist.length && hist[0].exerciseId !== exerciseId ? hist.filter(h => h.changed).slice(-1)[0] : null;
  // Where you stand and which way it has gone: the chart shows the shape, this says what it means.
  const shownHist = hist.slice(-24);
  const firstRow = shownHist[0], latest = shownHist[shownHist.length - 1];
  const delta = firstRow && Training.strengthOf(firstRow) > 0 && latest ? Math.round(((Training.strengthOf(latest) - Training.strengthOf(firstRow)) / Training.strengthOf(firstRow)) * 1000) / 10 : 0;
  const isPB = !!(latest && Training.strengthOf(latest) > 0 && Training.strengthOf(latest) >= max);
  // Month ticks under the chart, rather than two raw ISO dates at its ends: "Jun / Jul / Aug" is
  // what anybody scanning the shape of a run actually reads it against.
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const today = Store.todayISO();
  // The three numbers MacroFactor and TrainHeroic lead a lift with: your best estimate, your best
  // set, and how often you have done it. Records are rebuilt from the logs (Training.computePRs), so
  // a mistyped set that was corrected cannot leave a phantom best behind.
  const pr = Training.computePRs(t.logs)[exerciseId] || null;
  const cue = ex ? Training.cueSource(ex, t.custom) : null;
  // "yesterday" / "3 days ago" sit mid-sentence in lower case; a written date ("5 Nov") keeps its
  // capital and takes "on".
  const whenIn = (iso) => { const r = relativeDay(iso, today); return /^\d+ [A-Z]/.test(r) ? 'on ' + r : r.toLowerCase(); };
  const stats = [
    !pinned && pr && { v: Training.toMachine(pr.e1rm, wholeSpec), unit: machineSuffix(wholeSpec, units), l: 'Best est. 1RM' },
    pr && (pr.weightKg > 0
      ? { v: Training.toMachine(pr.weightKg, spec), unit: machineSuffix(spec, units), tail: ' × ' + pr.reps, l: 'Best set, ' + whenIn(pr.dateISO) }
      : { v: pr.reps, unit: ' reps', l: 'Best set, ' + whenIn(pr.dateISO) }),
    { v: own.length, l: own.length === 1 ? 'Session' : 'Sessions' },
  ].filter(Boolean);
  const monthTicks = [];
  shownHist.forEach((h, i) => {
    const m = MONTH[parseInt(h.dateISO.slice(5, 7), 10) - 1];
    if (!monthTicks.length || monthTicks[monthTicks.length - 1].label !== m) monthTicks.push({ label: m, i: i });
  });

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="History" title="Movement" />
      <div className="flex items-start justify-between gap-2 mb-2">
        <h1 className="text-[19px] font-bold leading-tight">{ex ? ex.name : exerciseId}</h1>
        {/* The PR moment the block review celebrates gets a home outside the session too. */}
        {isPB && (
          <span className="pf text-[12px] shrink-0 px-2 py-1" style={{ background: 'var(--seg-on)', color: 'var(--seg-on-text)' }}>Best yet ▲</span>
        )}
      </div>
      <div className="mb-4"><MuscleTags exerciseId={exerciseId} custom={t.custom} /></div>
      {hist.length > 0 && (
        <div className="grid gap-2 mb-5" style={{ gridTemplateColumns: 'repeat(' + stats.length + ', minmax(0, 1fr))' }}>
          {stats.map(st => (
            <div key={st.l} className="px-2.5 py-2.5" style={{ background: 'var(--sunk)' }}>
              {/* The figure in Silkscreen, its unit and the reps in Plex beside it (DESIGN.md, Type). */}
              <div className="whitespace-nowrap">
                <span className="text-[16px] num tnum">{st.v}</span>
                {st.unit && <span className="text-[12px]" style={{ marginLeft: 2 }}>{st.unit}</span>}
                {st.tail && <span className="text-[13px]" style={{ fontWeight: 600 }}>{st.tail}</span>}
              </div>
              <div className="text-[11px] mt-1 leading-tight" style={{ color: 'var(--muted)' }}>{st.l}</div>
            </div>
          ))}
        </div>
      )}
      {cue && (
        <Section title="How to do it" className="mb-5">
          <p className="text-[15px] leading-snug py-3">{cue.text}</p>
          {cue.from && <div className="text-[12px] -mt-1 mb-2" style={{ color: 'var(--muted)' }}>From {cue.from}, which this is a way of doing.</div>}
        </Section>
      )}
      {ex && ex.custom && update && t.custom.length > 1 && (
        <div className="mb-6">
          <Row title="Merge into another movement" sub="Saved this one twice? Move its sets into the one you keep" onClick={() => setMerging(true)} />
        </div>
      )}
      {merging && <MergeSheet db={db} update={update} showToast={showToast} fromId={exerciseId} onClose={() => setMerging(false)} onMerged={onMerged} />}

      {hist.length > 1 && (() => {
        // 45-charts: question, answer, a priced measure, the plot, and the strip.
        const setText = (h) => (h.bw ? (h.topWeight > 0 ? '+' + Training.toMachine(h.topWeight, spec) + machineSuffix(spec, units) : 'Bodyweight') : Training.toMachine(h.topWeight, spec) + machineSuffix(spec, units)) + ' × ' + h.topReps;
        const readSet = (h) => 'Top set ' + setText(h) + ', ' + h.sets + (h.sets === 1 ? ' set.' : ' sets.');
        const mainLabel = pinned ? 'Top pin' : bestSetView ? 'Best set' : 'Est. 1RM';
        const mainFig = pinned ? Training.toMachine(latest.topWeight, spec) + machineSuffix(spec, units)
          : bestSetView ? setText(latest) : Training.toMachine(Training.strengthOf(latest), wholeSpec) + machineSuffix(wholeSpec, units);
        const ownVol = shownHist.filter(h => h.exerciseId === exerciseId && h.tonnage > 0);
        const volOK = !pinned && ownVol.length >= 2;
        const measure = liftMeasure === 'volume' && volOK ? 'volume' : 'main';
        const volFig = (v) => String(Math.round(toDisplayWeight(v, units)));
        const firstOwnVol = ownVol[0], lastOwnVol = ownVol[ownVol.length - 1];
        const volDelta = firstOwnVol && lastOwnVol ? Math.round(((lastOwnVol.tonnage - firstOwnVol.tonnage) / firstOwnVol.tonnage) * 1000) / 10 : 0;
        const shownDelta = measure === 'volume' ? volDelta : delta;
        const answer = shownDelta > 0 ? 'Up ' + shownDelta + '% over these ' + shownHist.length + ' sessions.'
          : shownDelta < 0 ? 'Down ' + Math.abs(shownDelta) + '% over these ' + shownHist.length + ' sessions.'
          : 'Level over these ' + shownHist.length + ' sessions.';
        return (
          <section className="ms-chart p-4" aria-label="Am I getting stronger?">
            <h3 className="text-[15px] mb-1" style={{ fontWeight: 700 }}>Am I getting stronger?</h3>
            <div className="flex items-baseline gap-2">
              {measure === 'main' && bestSetView ? <span className="text-[20px]" style={{ fontWeight: 700 }}>{mainFig}</span> : <>
                <span className="num text-[22px]">{measure === 'volume' ? volFig(lastOwnVol.tonnage) : String(pinned ? Training.toMachine(latest.topWeight, spec) : Training.toMachine(Training.strengthOf(latest), wholeSpec))}</span>
                <span className="text-[14px]" style={{ fontWeight: 600, color: 'var(--muted)' }}>{measure === 'volume' ? unitLabel(units) : (pinned ? machineSuffix(spec, units) : machineSuffix(wholeSpec, units)).trim()}</span>
              </>}
            </div>
            <div className="text-[13px] leading-snug mb-3" style={{ color: shownDelta > 0 ? 'var(--good-ink)' : 'var(--text2)' }}>
              {measure === 'volume' ? 'Volume, every working set added up. ' : ''}{answer}
            </div>
            {!pinned && (
              <div className="mb-3">
                <Seg value={measure} onChange={setLiftMeasure} options={[
                  { v: 'main', l: mainLabel, price: bestSetView ? null : mainFig.replace(/[^0-9.]/g, '') || null, aria: mainLabel + ', ' + mainFig },
                  { v: 'volume', l: 'Volume', price: volOK ? volFig(lastOwnVol.tonnage) : null, off: !volOK, why: 'needs two sessions with weights',
                    aria: volOK ? 'Volume, ' + volFig(lastOwnVol.tonnage) + ' ' + unitLabel(units) : undefined },
                ]} />
                {!volOK && <div className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>Volume shows once two sessions have weights on them.</div>}
              </div>
            )}
            <LiftChart hist={shownHist} exerciseId={exerciseId} measure={measure === 'volume' ? 'volume' : pinned ? 'top' : 'e1rm'}
              axis={measure === 'volume' || !bestSetView}
              fmt={measure === 'volume' ? volFig : pinned ? (v => String(Training.toMachine(v, spec))) : (v => String(Training.toMachine(v, wholeSpec)))}
              unit={measure === 'volume' ? unitLabel(units) : pinned ? machineSuffix(spec, units).trim() : machineSuffix(wholeSpec, units).trim()}
              readSet={readSet} />
          </section>
        );
      })()}

      {cameFrom && (
        <Card className="p-4 mb-4">
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--warn)' }}>Rotated</div>
          <div className="text-[12px] leading-snug" style={{ color: 'var(--text2)' }}>
            You came here from {hist.filter(h => h.exerciseId !== exerciseId).slice(-1)[0].name.toLowerCase()} {whenIn(cameFrom.dateISO)}.
            The earlier sessions are in the chart in grey, because the muscle carried on from where it
            was but the weight on this movement started again.
          </div>
        </Card>
      )}

      {stall && (
        <Card className="p-4 mb-4" style={{ background: 'color-mix(in srgb, var(--warn) 12%, var(--surface2))' }}>
          <div className="text-[13px] leading-snug">{stall.advice}</div>
        </Card>
      )}

      <Card className="p-4">
        <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--muted)' }}>Every session</div>
        {hist.slice().reverse().map((h, i) => (
          <div key={i} className="flex items-baseline justify-between gap-2 py-2 border-t" style={{ borderColor: 'var(--border)' }}>
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              {relativeDay(h.dateISO, today)}
              {h.exerciseId !== exerciseId && <span className="block text-[11px]" style={{ color: 'var(--muted2)' }}>{h.name}</span>}
            </span>
            <span className="text-[12px]">{h.sets} sets · top {h.bw ? (h.topWeight > 0 ? '+' + Training.toMachine(h.topWeight, spec) + machineSuffix(spec, units) : 'BW') : Training.toMachine(h.topWeight, spec) + machineSuffix(spec, units)} x {h.topReps}</span>
          </div>
        ))}
        {!hist.length && <div className="text-[12px]" style={{ color: 'var(--muted)' }}>No sessions with this movement yet.</div>}
      </Card>
    </div>
  );
}

// ---- settings ---------------------------------------------------------------------------------
function TrainSettings({ db, update, showToast, onBack, onHowItWorks }) {
  useBackClose(onBack);
  const t = tdb(db);
  // Read straight off the account on every render. It used to be copied into local state, which went
  // stale the moment anything else wrote a preference while this screen was open.
  const prefs = t.prefs;
  const [gymEdit, setGymEdit] = useState(null);
  const gyms = gymsOf(db);
  const targets = trainTargets(db);
  function saveGym(g) {
    trainUpdate(update, (tr) => {
      tr.gyms = tr.gyms || [];
      const named = Object.assign({}, g, { name: uniqueGymName(tr.gyms, g.name, g.id) });
      const i = tr.gyms.findIndex(x => x.id === named.id);
      if (i >= 0) tr.gyms[i] = Object.assign({}, tr.gyms[i], named); else tr.gyms.push(named);
      if (!tr.prefs.currentGymId) tr.prefs = Object.assign({}, tr.prefs, { currentGymId: named.id });
    });
    setGymEdit(null);
  }
  function set(k, v) {
    trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { [k]: v }); });
  }
  function resetTargets() {
    const key = Training.styleOf(prefs.style).toFailure ? 'volumeTargetsMinmax' : 'volumeTargets';
    trainUpdate(update, (tr) => { tr[key] = {}; });
    showToast && showToast('Volume bands back to the defaults for your experience.');
  }
  // How many muscles' bands your own blocks have nudged away from the research defaults - the one
  // number that makes folding the seventeen-row table safe, because most visits the answer is none.
  // Judged against the defaults for the STYLE being trained, not against the volume model's. Min-max
  // lands nowhere near the volume bands by design - it is a different bet about how many hard sets a
  // muscle wants - so measuring one against the other told everybody running the house method that
  // all seventeen of their bands had been changed from default, on an account that had never touched
  // one. The line exists to say "you have not moved anything", and it could never say it.
  const defaults = Training.defaultTargets({ experience: prefs.experience, style: prefs.style });
  const changedCount = Training.MUSCLES.filter(m => targets[m].mav !== defaults[m].mav || targets[m].mrv !== defaults[m].mrv).length;
  const [bandsOpen, setBandsOpen] = useState(false);

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Back" title={'Training settings'} />
      

      {/* Three groups by WHEN a setting matters - you, in a session, the model - rather than by when
          it happened to be added. A seventeen-row bands table and a kg/lb toggle used to sit in one
          undifferentiated list, at the same visual weight. */}
      <Card className="p-0 overflow-hidden mb-4">
        <CardHead title="You" />
        <div className="p-3.5">
          <Field label="Weight units" hint="Only changes what you see. Everything is stored the same way underneath.">
            <Seg value={prefs.units} onChange={v => set('units', v)} options={[{ v: 'kg', l: 'kg' }, { v: 'lb', l: 'lb' }]} />
          </Field>
          <Field label="Experience" hint="Sets the volume bands your coverage is judged against.">
            <Seg value={prefs.experience} onChange={v => set('experience', v)} options={[{ v: 'beginner', l: 'Newer' }, { v: 'intermediate', l: 'A while' }, { v: 'advanced', l: 'Years' }]} />
          </Field>
          <div className="pf text-[11px] uppercase mb-2" style={{ color: 'var(--muted)', letterSpacing: '0.12em' }}>Where you train</div>
          {gyms.map(g => (
            <button key={g.id} onClick={() => setGymEdit(g)} className="w-full text-left flex items-center justify-between gap-2 py-3 border-t" style={{ borderColor: 'var(--border)' }}>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold truncate">{g.name}</span>
                {/* Only when there is something left to say. On an unnamed commercial gym the kind IS
                    the name, so the second line would repeat the first - which is what made a list of
                    saved gyms read as one gym over and over. The picker marks which one you are set
                    to; so does this, because on a row of same-kind gyms it is the only thing that
                    tells one from another. */}
                {(gymSummary(g) || t.prefs.currentGymId === g.id) && (
                  <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>
                    {[t.prefs.currentGymId === g.id ? 'Where you are now' : '', gymSummary(g)].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
              <Icon.chevron width="16" height="16" style={{ color: 'var(--muted2)', flexShrink: 0 }} />
            </button>
          ))}
          {!gyms.length && <div className="text-[12px] mb-2" style={{ color: 'var(--muted2)' }}>None saved yet. Anything a saved gym has not got is swapped for something that works.</div>}
          <button onClick={() => setGymEdit('new')} className="pixel-box w-full h-11 text-[12px] mt-2" style={{ background: 'var(--surface2)' }}>+ Add a gym</button>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden mb-4">
        <CardHead title="In a session" />
        <div className="p-3.5">
          <Field label="Rest timer" hint="Starts when you tick a working set. Stays quiet after a drop set or mid-superset, where the point is not to rest.">
            <Seg value={prefs.restTimer ? 'on' : 'off'} onChange={v => set('restTimer', v === 'on')} options={[{ v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />
          </Field>
          {prefs.restTimer && (
            <Field label="Rest between sets" hint="Your standard rest, on every set of every programme. Plan uses the time each programme writes on its own lines.">
              <Seg value={+prefs.restSec > 0 ? +prefs.restSec : 0} onChange={v => set('restSec', v || null)}
                options={[{ v: 0, l: 'Plan' }, { v: 120, l: '2:00' }, { v: 150, l: '2:30' }, { v: 180, l: '3:00' }]} />
            </Field>
          )}
          <Field label="Keep the screen on" hint="Stops the phone sleeping between sets while a session is open. Nothing is held once you step out of it.">
            <Seg value={prefs.keepAwake === false ? 'off' : 'on'} onChange={v => set('keepAwake', v === 'on')} options={[{ v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />
          </Field>
          <Field label="Sound when rest ends" hint="It buzzes either way. On an iPhone with the screen off the alert can arrive late, which is a limit of installed web apps rather than something we can fix.">
            <Seg value={prefs.restSound === false ? 'off' : 'on'} onChange={v => set('restSound', v === 'on')} options={[{ v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />
          </Field>
          <Field label="Plate calculator" hint="Shows what to hang on each side under barbell movements.">
            <Seg value={prefs.plateCalc === false ? 'off' : 'on'} onChange={v => set('plateCalc', v === 'on')} options={[{ v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} />
          </Field>
        </div>
      </Card>

      {/* The bands table folds to a one-line summary that says whether you have touched it at all -
          which used to take reading all seventeen rows to find out - and the rules move in beside it
          as a plain read link rather than a full-width card of its own. */}
      <Card className="p-0 overflow-hidden mb-4">
        <CardHead title="Your volume bands" />
        <button onClick={() => setBandsOpen(v => !v)} className="w-full text-left flex items-center justify-between gap-2 px-3.5 py-3">
          <span className="text-[12.5px]" style={{ color: 'var(--text2)' }}>
            {Training.MUSCLES.length} muscles{changedCount ? ' · ' + changedCount + ' changed from default' : ''}
          </span>
          <span className="pf text-[11px] uppercase shrink-0" style={{ color: 'var(--accent-ink)' }}>{bandsOpen ? 'close' : 'open ›'}</span>
        </button>
        {bandsOpen && (
          <div className="px-3.5 pb-3.5" style={{ borderTop: '2px solid var(--border)' }}>
            <div className="text-[11px] my-3 leading-snug" style={{ color: 'var(--muted)' }}>
              These start from the research and then move as your blocks show what you recover from.
            </div>
            {Training.MUSCLES.map(m => (
              <div key={m} className="flex items-baseline justify-between py-1 text-[12px]">
                <span style={{ color: 'var(--text2)' }}>{Training.MUSCLE_LABEL[m]}</span>
                <span style={{ color: 'var(--muted)' }}>{targets[m].mev} - {targets[m].mav} <span style={{ color: 'var(--muted2)' }}>(max {targets[m].mrv})</span></span>
              </div>
            ))}
            <Btn kind="ghost" onClick={resetTargets} className="w-full mt-3">Reset to defaults</Btn>
          </div>
        )}
        <button onClick={onHowItWorks} className="w-full text-left flex items-center justify-between gap-2 px-3.5 py-3" style={{ borderTop: '2px solid var(--border)' }}>
          <span className="text-[12.5px]" style={{ color: 'var(--text2)' }}>How your plan is built</span>
          <span className="pf text-[11px] uppercase shrink-0" style={{ color: 'var(--accent-ink)' }}>read ›</span>
        </button>
      </Card>

      {gymEdit && (
        <GymEditor gym={gymEdit === 'new' ? null : gymEdit} db={db} update={update} onSave={saveGym} onClose={() => setGymEdit(null)}
          onDelete={(id) => {
            trainUpdate(update, (tr) => {
              tr.gyms = (tr.gyms || []).filter(x => x.id !== id);
              if (tr.prefs.currentGymId === id) tr.prefs = Object.assign({}, tr.prefs, { currentGymId: (tr.gyms[0] || {}).id || null });
            });
            setGymEdit(null);
          }} />
      )}
    </div>
  );
}

/* ============================================================================
 * AI: proposals and prose only
 * ----------------------------------------------------------------------------
 * Two calls, and neither returns a number the engine could compute. They write
 * sentences about a block: the coverage advice and the end-of-block review. Every set count, every rep range, every volume judgement on
 * screen comes from training.js. Each is Premium-gated in ai-proxy by the
 * signature phrase at the top of its prompt.
 * ==========================================================================*/

// Both training write-ups are spoken by the buddy, not by an anonymous coach, so the prompt gets the
// name of the individual the person is actually raising. {{NAME}} lives in prompts.jsx purely so that
// file can stay strings and nothing else.
function buddyVoice(prompt, db) {
  return String(prompt).replace('{{NAME}}', buddyName(db));
}
// The buddy's name, or a stand-in that still reads as a companion rather than a job title. Shared by
// every Train surface that speaks, so one unnamed buddy cannot be "Your buddy" here and blank there.
function buddyName(db) {
  return ((db && db.buddy && db.buddy.name) || '').trim() || 'your buddy';
}
// Advice on a gap. The audit is handed over finished, and the shortlist of movements is computed by
// Training.suggestFor, so the model is choosing and explaining rather than prescribing.
async function coverageAdvice(db, cov, block, week) {
  const t = tdb(db);
  const currentIds = block ? Training.weekSessions(block, week).reduce((a, s) => a.concat(s.exercises.map(e => e.exerciseId)), []) : [];
  const payload = {
    weeklySets: cov.rows.map(r => ({ muscle: r.label, sets: r.sets, mev: r.mev, mav: r.mav, mrv: r.mrv, band: r.band })),
    aboveCeiling: cov.overs.map(r => r.label),
    shortlist: cov.gaps.slice(0, 4).map(g => ({
      muscle: g.label,
      options: Training.suggestFor(g.muscle, { equipment: t.prefs.equipment, dislikes: t.prefs.dislikes, custom: t.custom, currentExerciseIds: currentIds, limit: 4 }).map(e => e.name),
    })),
    currentPlan: currentIds.map(id => (Training.byId(id, t.custom) || {}).name).filter(Boolean),
    // Whether they are cutting changes what "good" looks like, and the buddy should know.
    eatingPhase: db.profile && db.profile.goal ? db.profile.goal : null,
  };
  const j = await aiRequest({
    model: AI_MODEL_FAST, max_tokens: 400,
    messages: [{ role: 'user', content: buddyVoice(COVERAGE_PROMPT, db) + '\n\nThe audit (JSON):\n' + JSON.stringify(payload) + '\n\nYour advice:' }],
  });
  return { text: ((j.content || []).filter(b => b.type === 'text').map(b => b.text).join('') || '').trim() };
}

// The end-of-block write-up, from figures Training.reviewBlock already settled.
async function blockReviewProse(db, review) {
  const payload = {
    adherencePct: review.adherence,
    sessionsLogged: review.sessionsLogged,
    lifts: review.lifts.slice(0, 8).map(l => ({ name: l.name, changePct: l.deltaPct, sessions: l.sessions })),
    stalled: review.stalled.map(l => l.name),
    weeklySetsActual: review.coverage.rows.map(r => ({ muscle: r.label, sets: r.sets, band: r.band })),
    eatingPhase: db.profile && db.profile.goal ? db.profile.goal : null,
  };
  const j = await aiRequest({
    model: AI_MODEL_FAST, max_tokens: 450,
    messages: [{ role: 'user', content: buddyVoice(BLOCK_REVIEW_PROMPT, db) + '\n\nThe block (JSON):\n' + JSON.stringify(payload) + '\n\nYour write-up:' }],
  });
  return ((j.content || []).filter(b => b.type === 'text').map(b => b.text).join('') || '').trim();
}

/* ---- reading files ---------------------------------------------------------
 * A written programme you already own, as a spreadsheet, read exactly - no model
 * in the way. A spreadsheet keeps the STRUCTURE: columns are weeks and rows are
 * exercises, which is most of its meaning.
 * ------------------------------------------------------------------------- */

// Minimal .xlsx reader. An xlsx is a zip of XML, and browsers can inflate a raw deflate stream, so
// this needs no library: walk the zip's central directory, inflate the two parts we care about
// (the shared string table and the first worksheet), then read the cells. Anything unexpected
// throws and the caller falls back to asking for a CSV, which is a fair thing to ask.
//
// It hands back the GRID, rows of cells, rather than text. A written programme is a grid - column 5
// is the working sets and column 13 is the rest - and Training.blocksFromGrid reads it as one,
// exactly, without a model in the way.
async function readXlsx(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  // End of central directory: scan back for its signature (0x06054b50).
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    entries[name] = { method, compSize, localOff };
    p += 46 + nameLen + extraLen + commentLen;
  }
  async function read(name) {
    const e = entries[name];
    if (!e) return '';
    // The local header repeats the name and extra fields, and its lengths are the authoritative ones.
    const lnameLen = dv.getUint16(e.localOff + 26, true);
    const lextraLen = dv.getUint16(e.localOff + 28, true);
    const start = e.localOff + 30 + lnameLen + lextraLen;
    const raw = buf.subarray(start, start + e.compSize);
    if (e.method === 0) return new TextDecoder().decode(raw);
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([raw]).stream().pipeThrough(ds));
    return await out.text();
  }
  const sharedXml = await read('xl/sharedStrings.xml');
  const shared = [];
  String(sharedXml).replace(/<si>([\s\S]*?)<\/si>/g, (_, si) => {
    // A cell's string can be split across several runs, so gather every <t> inside the item.
    let s = '';
    String(si).replace(/<t[^>]*>([\s\S]*?)<\/t>/g, (__, t) => { s += t; return ''; });
    shared.push(s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
    return '';
  });
  const sheetName = Object.keys(entries).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  const sheetXml = await read(sheetName);
  if (!sheetXml) throw new Error('no worksheet');
  // Rebuild the grid, keeping empty columns so a week-per-column layout stays aligned.
  const rows = [];
  String(sheetXml).replace(/<row[^>]*>([\s\S]*?)<\/row>/g, (_, rowXml) => {
    const cells = [];
    String(rowXml).replace(/<c([^>]*?)\/>|<c([^>]*?)>([\s\S]*?)<\/c>/g, (__, selfAttrs, attrs, inner) => {
      // The self-closing case FIRST, and non-greedy. A blank-but-styled cell is written
      // `<c r="A14" s="1"/>`, and matching `<c([^>]*)>` against it captures the trailing slash
      // as an attribute and then runs on to the next `</c>` several columns later - swallowing
      // every cell in between and shifting the whole row left. A spreadsheet read that way is
      // not slightly wrong, it is reps in the rest column.
      const a = selfAttrs || attrs || '';
      const ref = (a.match(/r="([A-Z]+)\d+"/) || [])[1] || '';
      let col = 0;
      for (let i = 0; i < ref.length; i++) col = col * 26 + (ref.charCodeAt(i) - 64);
      const isShared = /t="s"/.test(a);
      const v = ((inner || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const inlineT = ((inner || '').match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
      let text = inlineT != null ? inlineT : (v == null ? '' : (isShared ? (shared[+v] || '') : v));
      while (cells.length < Math.max(0, col - 1)) cells.push('');
      cells.push(String(text));
      return '';
    });
    if (cells.some(c => c !== '')) rows.push(cells);
    return '';
  });
  if (!rows.length) throw new Error('empty sheet');
  return rows;
}

// A written programme, off a spreadsheet, exactly as written. Returns null when the sheet is not a
// programme - a food diary, a set of body-weight readings, a plan laid out some way this cannot
// read - so the caller can say so.
//
// Shaped like Training.blocksFromFile's answer on purpose: the two are the same act from the
// person's point of view, which is bringing in a plan they already own.
async function blocksFromSpreadsheet(file, custom) {
  const rows = await readXlsx(file);
  const res = Training.blocksFromGrid(rows, { custom: custom, fileName: file.name, name: sheetTitle(file.name) });
  if (!res) return null;
  return {
    blocks: res.blocks, custom: res.custom,
    // Named, not silently accepted. These are in the plan - the library grew an entry for each -
    // but a guessed classification is worth a look, and the person is the one who can look.
    problems: res.unknown.length
      ? [(res.unknown.length === 1 ? 'One movement was' : res.unknown.length + ' movements were') + ' not in the library, so I added ' + (res.unknown.length === 1 ? 'it' : 'them') + ': ' + res.unknown.slice(0, 6).join(', ')]
      : [],
  };
}

// Put an imported programme on the shelf: the library entries it needed first, then the blocks,
// re-pointed at whatever those entries collapsed into. Both ways in - the block-file loader on the
// blocks screen and the wizard's exact import - write through here, so a plan somebody owns lands
// the same way whichever door it came in by.
function addOwnedBlocks(update, res) {
  trainUpdate(update, (tr) => {
    if (res.custom && res.custom.length) {
      const merged = Training.mergeCustom(tr.custom || [], res.custom);
      tr.custom = merged.custom;
      Training.remapBlocks(res.blocks, merged.map);
    }
    tr.blocks = (tr.blocks || []).concat(res.blocks);
  });
}

// "The_MinMax_Program_5x.xlsx" is a name somebody chose; "The MinMax Program 5x" is the same name
// with the file system's punctuation taken back out of it.
function sheetTitle(fileName) {
  const base = String(fileName || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
  return base || 'Imported programme';
}

/* ============================================================================
 * The shared block library
 * ----------------------------------------------------------------------------
 * The community cookbook pattern, applied to training. What is published is ONE
 * WEEK (the template), never the built-out four weeks, because whoever runs it
 * next re-periodises it against their own volume landmarks and their own kit.
 * A block written by someone training six days on a full rack should not land on
 * a beginner with three dumbbells as-is. See Training.templateOf / adoptTemplate.
 * ==========================================================================*/

// Publish (or update) one of your blocks. Fire and forget, like submitPublicRecipe.
async function submitPublicBlock(block, prefs, custom) {
  try {
    if (!supa || !block) return;
    const payload = Training.templatePayload(block);
    const template = Training.templateDays(payload);
    if (!template.length) return;
    const sess = (await supa.auth.getSession()).data.session; if (!sess) return;
    const muscles = Training.plannedVolume(template, custom);
    await supa.rpc('submit_public_block', {
      p_block_key: block.id,
      p_title: block.name || 'Training block',
      p_goal: block.goal || 'hypertrophy',
      p_split: Training.splitKind(template, custom),
      p_days_per_week: template.length,
      p_weeks: block.weeks || 4,
      p_shape: block.shape || 'build3-deload1',
      p_experience: (prefs && prefs.experience) || 'intermediate',
      p_equipment: (prefs && prefs.equipment) || [],
      p_template: payload,
      p_muscles: muscles,
      p_total_sets: Training.round(Object.keys(muscles).reduce((a, m) => a + muscles[m], 0), 1),
      p_source_url: (block.sourceRef && block.sourceRef.url) || null,
      p_source_platform: (block.sourceRef && block.sourceRef.kind) || null,
      p_author_name: block.authorName || null,
      p_private: !!block.private,
    });
  } catch (e) { /* fire and forget */ }
}
async function retractPublicBlock(blockId) {
  try { if (supa) await supa.rpc('retract_public_block', { p_block_key: blockId }); } catch (e) {}
}
async function browsePublicBlocks(opts) {
  opts = opts || {};
  if (!supa) return [];
  const r = await supa.rpc('browse_public_blocks', {
    p_limit: opts.limit || 40, p_goal: opts.goal || null, p_days: opts.days || null,
    p_split: opts.split || null, p_experience: opts.experience || null,
    p_search: (opts.search && opts.search.trim()) || null,
  });
  if (r.error) throw new Error(r.error.message);
  return r.data || [];
}
async function bumpPublicBlockRuns(id) {
  try { if (supa) await supa.rpc('bump_public_block_runs', { p_id: id }); } catch (e) {}
}

const SPLIT_LABEL = { full: 'Full body', upper_lower: 'Upper / lower', ppl: 'Push pull legs', other: 'Custom split' };

// ---- the library screen -------------------------------------------------------------------------
function BlockLibrary({ db, update, showToast, isPremium, onUpgrade, onBack, onAdopt, initialPub, onStartBlock, onSaveBlock }) {
  useBackClose(onBack);
  const t = tdb(db);
  const targets = trainTargets(db);
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [days, setDays] = useState(t.prefs.daysPerWeek || null);
  const [split, setSplit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Opened from the Programmes library on one member's programme: straight to its preview.
  const [preview, setPreview] = useState(initialPub || null);

  async function load() {
    setBusy(true); setErr('');
    try { setItems(await browsePublicBlocks({ days: days, split: split, search: q })); }
    catch (e) { setErr('Could not reach the library just now.'); setItems([]); }
    setBusy(false);
  }
  useEffect(() => { load(); }, [days, split]);
  useEffect(() => { const h = setTimeout(load, 350); return () => clearTimeout(h); }, [q]);

  if (preview) {
    return <SharedBlockPreview db={db} pub={preview} onBack={() => (initialPub ? onBack() : setPreview(null))} onAdopt={onAdopt} onStartBlock={onStartBlock} onSaveBlock={onSaveBlock} />;
  }

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Back" title="Community programmes" />
      <p className="text-[13px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
        Programmes other members are running, as they wrote them. Anything your gym cannot do is swapped, and you are told.
      </p>

      {/* The same search and pills as the Programmes library, so the two read as one place. */}
      <label className="flex items-center gap-2 pl-3 pr-1 field-focus mb-3" style={{ minHeight: 52, margin: 2 }}>
        <span style={{ color: 'var(--muted)' }}><Icon.search width="24" /></span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search programmes or authors"
          aria-label="Search community programmes" className="flex-1 min-w-0 bg-transparent outline-none text-[15px]" style={{ minHeight: 44 }} />
      </label>
      <div className="flex flex-wrap gap-2 mb-4">
        <button onClick={() => { setDays(null); setSplit(null); }} aria-pressed={!days && !split} className={'ms-chip' + (!days && !split ? ' on' : '')}>All</button>
        {[3, 4, 5, 6].map(n => (
          <button key={n} onClick={() => setDays(days === n ? null : n)} aria-pressed={days === n} className={'ms-chip' + (days === n ? ' on' : '')}>{n} days</button>
        ))}
        {['full', 'upper_lower', 'ppl'].map(sp => (
          <button key={sp} onClick={() => setSplit(split === sp ? null : sp)} aria-pressed={split === sp} className={'ms-chip' + (split === sp ? ' on' : '')}>{SPLIT_LABEL[sp]}</button>
        ))}
      </div>

      {busy && items === null && <SkeletonRows n={4} />}
      {err && <div className="px-3 py-2.5 mb-4 text-[13px]" style={{ background: 'var(--sunk)' }}>{err}</div>}
      {items && items.length === 0 && !busy && !err && (
        <div className="py-4">
          <div className="text-[15px] mb-1" style={{ fontWeight: 600 }}>Nothing here yet</div>
          <div className="text-[13px] leading-snug" style={{ color: 'var(--muted)' }}>
            The library fills up as people share what they are running. Share yours from My programme and you can be the first.
          </div>
        </div>
      )}

      {(items || []).length > 0 && (
        <Section title={items.length + (items.length === 1 ? ' programme' : ' programmes')}>
          {items.map(pub => (
            <Row key={pub.id} title={pub.title}
              icon={<span className="text-[13px]" style={{ color: 'var(--link)', fontWeight: 700 }}>{initialsOf(pub.author_name)}</span>}
              sub={[pub.author_name ? 'by ' + pub.author_name : null, pub.days_per_week + ' days', SPLIT_LABEL[pub.split] || null, pub.runs > 0 ? pub.runs + ' running it' : null].filter(Boolean).join(' · ')}
              onClick={() => setPreview(pub)} />
          ))}
        </Section>
      )}
    </div>
  );
}


// What you see before committing to someone else's block: what it is, what it trains, and
// crucially what WE would change about it for you. Adopting silently would be the wrong move.
function SharedBlockPreview({ db, pub, onBack, onAdopt, onStartBlock, onSaveBlock }) {
  useBackClose(onBack);
  const t = tdb(db);
  const [starting, setStarting] = useState(false);
  /* The same preview a Macrosaurus pick gets (design: Train: programmes and community, screen 3),
     and run the same way: AS WRITTEN. It used to be re-periodised onto your own volume landmarks -
     "the author runs 48 sets, yours starts at 94" - which is a different programme with their name
     on it. The one thing still adapted is kit: a movement your gym cannot do is swapped for the
     nearest one it can, and every swap is listed, because that is your gym's call, not theirs. */
  const style = Training.templateStyle(pub.template);
  const days = Training.templateDays(pub.template);
  const gym = currentGym(db);
  const build = (startISO) => Training.adoptTemplate(days, {
    weeks: pub.weeks || 4, shape: 'as-written', style: style || 'minmax', intensity: 'high',
    gym: gym, equipment: gym ? null : t.prefs.equipment, dislikes: t.prefs.dislikes, custom: t.custom,
    goal: pub.goal, name: pub.title, daysPerWeek: pub.days_per_week, startISO: startISO || null,
    source: 'library', sourceRef: { kind: 'library', id: pub.id, author: pub.author_name || null },
  });
  const [result] = useState(() => build(null));
  const week = Training.weekSessions(result.block, 1).slice().sort((x, y) => x.dayOfWeek - y.dayOfWeek);
  const sets = week.reduce((a, s) => a + (s.exercises || []).reduce((b, e) => b + (e.target.sets || 0), 0), 0);
  const mins = Math.round(week.reduce((a, s) => a + sessionMins(s.exercises), 0) / Math.max(1, week.length));
  const fresh = (iso) => { const r = build(iso); r.block.archived = false; r.block.shared = false; return r.block; };

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Programmes" title="Community programme" />
      <h1 className="text-[20px] font-bold leading-tight mb-1">{pub.title}</h1>
      <div className="text-[13px] mb-4">
        <span style={{ color: 'var(--link)', fontWeight: 600 }}>{pub.author_name ? 'Shared by ' + pub.author_name : 'Shared by a member'}</span>
        {pub.runs > 0 && <span style={{ color: 'var(--muted)' }}> · {pub.runs} running it</span>}
      </div>
      <div className="px-3 py-2.5 mb-4 text-[13px] leading-snug" style={{ background: 'var(--sunk)' }}>
        A member's programme, as they wrote it. The weights and reps you log are yours alone; nothing about you is shared back.
      </div>
      <div className="grid grid-cols-4 gap-2 text-center mb-5">
        {[[week.length, 'days/wk'], [result.block.weeks, 'weeks'], [sets, 'sets/wk'], [mins, 'min a day']].map(([v, l]) => (
          <div key={l} className="py-2.5" style={{ background: 'var(--sunk)' }}>
            <div className="text-[17px] num tnum">{v}</div>
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>{l}</div>
          </div>
        ))}
      </div>
      {result.swaps.length > 0 && (
        <div className="px-3 py-2.5 mb-5 text-[13px] leading-snug" style={{ background: 'var(--sunk)' }}>
          <div style={{ fontWeight: 600 }}>Swapped for {gym ? gym.name : 'your kit'}</div>
          {result.swaps.map((sw, i) => (
            <div key={i} style={{ color: 'var(--text2)' }}>{sw.to ? sw.from + ' → ' + sw.to : sw.from + ' left out, no kit for it'} <span style={{ color: 'var(--muted)' }}>({sw.day})</span></div>
          ))}
        </div>
      )}
      <Section title="The week">
        {week.map((d, di) => (
          <div key={d.id} className="py-3" style={di ? { borderTop: '2px solid var(--border)' } : null}>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
              <span className="text-[14px] min-w-0" style={{ fontWeight: 700 }}>
                <span style={{ color: 'var(--link)' }}>{WEEKDAYS[d.dayOfWeek]}</span> · {d.name.split(' - ')[0]}
              </span>
              <span className="text-[12px] tnum shrink-0" style={{ color: 'var(--muted)' }}>about {sessionMins(d.exercises)} min</span>
            </div>
            {Training.sessionItems(d).map(e => (
              <div key={e.id} className="flex items-baseline justify-between gap-3 text-[13px] leading-snug py-0.5">
                <span className="min-w-0" style={{ color: 'var(--text2)' }}><ExerciseName id={e.exerciseId} custom={t.custom} /></span>
                <span className="tnum shrink-0" style={{ color: 'var(--muted)' }}>{Training.setsLabel(e.target)} × {Training.repLabel(e.target)}</span>
              </div>
            ))}
          </div>
        ))}
      </Section>

      <StickyAction>
        <Btn className="w-full" onClick={() => setStarting(true)}>Start this programme</Btn>
        {onSaveBlock && (
          <button onClick={() => { bumpPublicBlockRuns(pub.id); onSaveBlock(fresh(null)); }} className="w-full text-[13px] mt-1"
            style={{ color: 'var(--link)', fontWeight: 600, minHeight: 44 }}>Save for later</button>
        )}
      </StickyAction>
      {starting && (
        <StartProgrammeSheet db={db} name={pub.title} by={pub.author_name ? 'by ' + pub.author_name : ''}
          onClose={() => setStarting(false)}
          onStart={(iso) => { setStarting(false); bumpPublicBlockRuns(pub.id); (onStartBlock || onAdopt)(fresh(iso)); }}
          onCustomise={onAdopt ? () => { setStarting(false); bumpPublicBlockRuns(pub.id); onAdopt(fresh(Store.todayISO())); } : null} />
      )}
    </div>
  );
}

/* ============================================================================
 * Gyms
 * ----------------------------------------------------------------------------
 * Nobody thinks about their gym as nine equipment checkboxes, and most people
 * train in more than one place. A saved gym carries what is there AND what to
 * reach for first, because the best choice for a muscle genuinely differs by
 * setting: in a full gym a machine or cable usually wins for hypertrophy work,
 * while at home with nobody to spot you the safe way to train hard is
 * stretch-biased dumbbell work you can bail out of.
 * ==========================================================================*/

function gymsOf(db) { return (tdb(db).gyms) || []; }
function currentGym(db) {
  const t = tdb(db);
  const list = t.gyms || [];
  if (!list.length) return null;
  return list.filter(g => g.id === t.prefs.currentGymId)[0] || list[0];
}
/* The line UNDER a gym's name, so it must never be the name again.
 *
 * A gym saved without a name takes its KIND as its name (see `uniqueGymName`), and this used to open
 * with that same kind - so every unnamed gym in the list read "Bodybuilding gym" over "Bodybuilding
 * gym", and seven saved gyms looked like the same one drawn seven times. The kind is worth saying
 * only when the name has not already said it. Every caller draws `g.name` directly above this. */
function gymSummary(g) {
  if (!g) return 'Not set';
  const base = Training.GYMS[g.type] || Training.GYMS.custom;
  const bits = [];
  const named = (g.name || '').trim().toLowerCase();
  if (named !== base.label.trim().toLowerCase()) bits.push(base.label);
  if (g.type === 'home' || g.type === 'minimal') {
    bits.push(g.bench === false ? 'no bench' : 'bench');
    bits.push(g.pullupBar === false ? 'no bar' : 'pull-up bar');
  }
  return bits.join(' · ');
}

/* A name that is not already taken.
 *
 * Saving a gym with the "Call it" field blank falls back to the kind's label, which is fine once and
 * indistinguishable twice: a second unnamed commercial gym was also called "Bodybuilding gym", and a
 * seventh was too. Nothing about a commercial gym's record differs from another's, so once the names
 * match there is no way left to tell them apart - not in settings, and not in the picker that asks
 * which one you are standing in. Numbered from the second one on; the first keeps the plain label. */
function uniqueGymName(list, name, selfId) {
  const taken = (list || []).filter(g => g.id !== selfId).map(g => (g.name || '').trim().toLowerCase());
  const base = (name || '').trim();
  if (!base || taken.indexOf(base.toLowerCase()) === -1) return base;
  for (let n = 2; n < 99; n++) {
    const t = base + ' ' + n;
    if (taken.indexOf(t.toLowerCase()) === -1) return t;
  }
  return base;
}

// Create or edit one gym. The two follow-ups for a home setup are not optional detail: a bench
// unlocks every pressing angle and most rowing, and a bar is the only real vertical pull. Getting
// them wrong is how an app ends up prescribing incline presses to someone with no bench.
function GymEditor({ gym, db, update, onSave, onDelete, onClose }) {
  useBackClose(onClose);
  const [name, setName] = useState((gym && gym.name) || '');
  const [type, setType] = useState((gym && gym.type) || 'commercial');
  const [bench, setBench] = useState(gym ? gym.bench !== false : true);
  const [bar, setBar] = useState(gym ? gym.pullupBar !== false : true);
  const [equipment, setEquipment] = useState((gym && gym.equipment) || []);
  const EQUIP = [['barbell', 'Barbell'], ['dumbbell', 'Dumbbells'], ['machine', 'Machines'], ['cable', 'Cables'],
    ['bodyweight', 'Bodyweight'], ['band', 'Bands'], ['kettlebell', 'Kettlebells'], ['smith', 'Smith'], ['ez', 'EZ bar'], ['trapbar', 'Trap bar']];
  const asksKit = type === 'home' || type === 'minimal';
  // The machines this gym has been taught. Read live, because they change under the dialog (stopping
  // one, or changing its units) while the dialog's own `gym` is the snapshot it opened with.
  const t = db ? tdb(db) : null;
  const live = gym && db ? (gymsOf(db).filter(g => g.id === gym.id)[0] || gym) : gym;
  const machines = (live && live.machines) || {};
  const usedIds = Object.keys(machines).filter(id => machines[id] && machines[id].use);
  const loadOnly = Object.keys(machines).filter(id => machines[id] && machines[id].load && !usedIds.some(u => machines[u].use === id));
  const [mrow, setMrow] = useState(null);       // plan movement id whose options are open
  const [srow, setSrow] = useState(null);       // a programme line's answer, open
  const stations = live ? Training.gymStations(live, t.custom) : [];
  const [munits, setMunits] = useState(null);   // id of the movement whose units are being changed
  const nameOf = (id) => (Training.byId(id, t && t.custom) || {}).name || id;
  function editMachine(id, fn) {
    trainUpdate(update, (tr) => {
      const g = (tr.gyms || []).filter(x => x.id === gym.id)[0];
      if (!g || !g.machines) return;
      fn(g.machines);
      Object.keys(g.machines).forEach(k => { const m = g.machines[k]; if (!m || (!m.use && !m.load)) delete g.machines[k]; });
    });
  }

  return (
    <>
    <div role="dialog" aria-modal="true" aria-label="Edit gym" className="fixed inset-0 z-[86] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm pixel-box p-4 fade-in max-h-[88vh] overflow-y-auto" style={{ background: 'var(--card)' }} onClick={e => e.stopPropagation()}>
        <h2 className="pf text-[12px] mb-4">{gym ? 'Edit gym' : 'Add a gym'}</h2>
        <Field label="Call it"><TextInput value={name} onChange={e => setName(e.target.value)} placeholder="My gym" /></Field>
        <Field label="What kind of place">
          <div className="flex flex-col gap-2">
            {Object.keys(Training.GYMS).map(k => {
              const g = Training.GYMS[k];
              return (
                <button key={k} onClick={() => setType(k)} className="pixel-box p-3 text-left"
                  style={{ background: type === k ? '#fff' : 'var(--surface2)', color: type === k ? '#111' : 'var(--text2)' }}>
                  <span className="block text-[13px] font-semibold">{g.label}</span>
                  <span className="block text-[11px] mt-0.5" style={{ color: type === k ? '#555' : 'var(--muted)' }}>{g.hint}</span>
                </button>
              );
            })}
          </div>
        </Field>

        {asksKit && (
          <Field label="What have you got" hint="These two decide more than anything else. Without a bench there is no incline work and not much rowing; without a bar there is no real vertical pull.">
            <div className="flex gap-2">
              <button onClick={() => setBench(!bench)} className="pixel-box flex-1 h-11 text-[12px]"
                style={{ background: bench ? 'var(--good)' : 'var(--surface2)', color: bench ? '#05140a' : 'var(--muted)' }}>
                {bench ? <span>Bench <Tick /></span> : 'No bench'}
              </button>
              <button onClick={() => setBar(!bar)} className="pixel-box flex-1 h-11 text-[12px]"
                style={{ background: bar ? 'var(--good)' : 'var(--surface2)', color: bar ? '#05140a' : 'var(--muted)' }}>
                {bar ? <span>Pull-up bar <Tick /></span> : 'No bar'}
              </button>
            </div>
          </Field>
        )}

        {type === 'custom' && (
          <Field label="Kit that is there">
            <div className="flex gap-2 flex-wrap">
              {EQUIP.map(([v, l]) => (
                <button key={v} onClick={() => setEquipment(equipment.indexOf(v) !== -1 ? equipment.filter(x => x !== v) : equipment.concat([v]))}
                  className="pixel-box px-3 py-2 text-[12px]"
                  style={{ background: equipment.indexOf(v) !== -1 ? 'var(--good)' : 'var(--surface2)', color: equipment.indexOf(v) !== -1 ? '#05140a' : 'var(--text2)' }}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
        )}

        {gym && db && update && (usedIds.length > 0 || loadOnly.length > 0) && (
          <Field label="Machines here" hint="What this gym has taught the plans. Another gym still gets the plan as written.">
            <div className="flex flex-col gap-2">
              {usedIds.map(id => {
                const use = machines[id].use;
                const sp = Training.loadSpecFor(use, { gym: live, custom: t.custom, prefs: t.prefs });
                return (
                  <button key={id} onClick={() => setMrow(id)} className="pixel-box p-3 text-left" style={{ background: 'var(--surface2)' }}>
                    <span className="block text-[13px] font-semibold">{nameOf(use)}</span>
                    <span className="block text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>
                      instead of {nameOf(id)}{sp.explicit ? ' · ' + Training.specLabel(sp) : ''}
                    </span>
                  </button>
                );
              })}
              {loadOnly.map(id => (
                <button key={id} onClick={() => setMunits(id)} className="pixel-box p-3 text-left" style={{ background: 'var(--surface2)' }}>
                  <span className="block text-[13px] font-semibold">{nameOf(id)}</span>
                  <span className="block text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>
                    {Training.specLabel(Training.loadSpecFor(id, { gym: live, custom: t.custom, prefs: t.prefs }))}
                  </span>
                </button>
              ))}
            </div>
          </Field>
        )}

        {/* Every line a programme asked about here, as you answered it, grouped by programme. */}
        {gym && db && update && stations.length > 0 && stations.map(group => (
          <Field key={group.title} label={'Machines for ' + group.title} hint="Picked in your workouts. Forget one and the next session asks again.">
            <div className="flex flex-col gap-2">
              {group.rows.map(r => (
                <button key={r.key} onClick={() => setSrow(r)} className="pixel-box p-3 text-left" style={{ background: 'var(--surface2)' }}>
                  <span className="block text-[13px] font-semibold">{r.line}</span>
                  <span className="block text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>{r.asWritten ? 'No particular machine' : r.name}</span>
                </button>
              ))}
            </div>
          </Field>
        ))}

        <div className="flex gap-2 mt-1">
          <Btn kind="ghost" className="flex-1" onClick={onClose}>Cancel</Btn>
          <Btn className="flex-1" onClick={() => onSave({
            id: (gym && gym.id) || 'gym_' + trainUid(),
            name: name.trim() || (Training.GYMS[type] || Training.GYMS.custom).label,
            type, bench, pullupBar: bar,
            equipment: type === 'custom' ? equipment : null,
          })}>Save</Btn>
        </div>
        {gym && onDelete && (
          <button onClick={() => onDelete(gym.id)} className="w-full py-3 text-[12px] mt-1" style={{ color: 'var(--danger)' }}>Delete this gym</button>
        )}
      </div>
    </div>
    {/* Siblings of the dialog, not children: a tap on a sheet's backdrop would otherwise bubble into
        the dialog's own close and take the whole editor away with it. */}
      {mrow && machines[mrow] && (
        <ActionSheet kicker="Machine here" title={nameOf(machines[mrow].use) + ' instead of ' + nameOf(mrow)} onClose={() => setMrow(null)}
          actions={[
            { label: 'Machine units', sub: 'kg, lb, pins or plates, and the smallest jump', onClick: () => setMunits(machines[mrow].use) },
            { label: 'Stop using it here', sub: nameOf(mrow) + ' goes back to being what the plan says.', danger: true,
              onClick: () => editMachine(mrow, (m) => { if (m[mrow]) delete m[mrow].use; }) },
          ]} />
      )}
      {srow && (
        <ActionSheet kicker={'At ' + live.name} title={srow.line} onClose={() => setSrow(null)}
          actions={[
            !srow.asWritten && srow.use && { label: 'Machine units', sub: 'kg, lb, pins or plates, and the smallest jump', onClick: () => setMunits(srow.use) },
            { label: 'Ask me again', sub: 'Forgets ' + (srow.asWritten ? 'the answer' : srow.name) + ' for this line. Your logged sets are kept.', danger: true,
              onClick: () => trainUpdate(update, (tr) => { Training.forgetStation((tr.gyms || []).filter(g => g.id === live.id)[0], srow.key); }) },
          ].filter(Boolean)} />
      )}
      {munits && (
        <MachineUnitsSheet name={nameOf(munits)} where={live.name}
          spec={Training.loadSpecFor(munits, { gym: live, custom: t.custom, prefs: t.prefs })}
          guess={Training.guessLoadUnit(t.logs, munits, t.custom)}
          onSave={(spec) => editMachine(munits, (m) => { m[munits] = Object.assign({}, m[munits], { load: { unit: spec.unit, step: spec.step, perSide: !!spec.perSide } }); })}
          onConvert={(mode) => trainUpdate(update, (tr) => { Training.relabelLoads(tr.logs, munits, mode); })}
          onClose={() => setMunits(null)} />
      )}
    </>
  );
}

// Pick where you are, at the start of a session. The reason this exists rather than one global
// setting: people genuinely train at home some days and a gym others, and a plan built for a cable
// stack is useless in a garage.
function GymPicker({ db, update, onClose, onPicked }) {
  useBackClose(onClose);
  const t = tdb(db);
  const gyms = gymsOf(db);
  const [editing, setEditing] = useState(gyms.length ? null : 'new');
  function save(g) {
    trainUpdate(update, (tr) => {
      tr.gyms = tr.gyms || [];
      const named = Object.assign({}, g, { name: uniqueGymName(tr.gyms, g.name, g.id) });
      const i = tr.gyms.findIndex(x => x.id === named.id);
      if (i >= 0) tr.gyms[i] = Object.assign({}, tr.gyms[i], named); else tr.gyms.push(named);
      tr.prefs = Object.assign({}, tr.prefs, { currentGymId: named.id });
    });
    setEditing(null);
    onPicked && onPicked(g);
  }
  return (
    <div role="dialog" aria-modal="true" aria-label="Your gyms" className="fixed inset-0 z-[85] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm pixel-box p-4 fade-in" style={{ background: 'var(--card)' }} onClick={e => e.stopPropagation()}>
        <h2 className="pf text-[12px] mb-1">Where are you training?</h2>
        <div className="text-[12px] mb-4 leading-snug" style={{ color: 'var(--muted)' }}>
          Anything your plan needs and this place has not got gets swapped for something that works.
        </div>
        {gyms.map(g => (
          <button key={g.id} onClick={() => {
            trainUpdate(update, (tr) => { tr.prefs = Object.assign({}, tr.prefs, { currentGymId: g.id }); });
            onPicked && onPicked(g);
          }} className="w-full text-left pixel-box p-3 mb-2 flex items-center justify-between gap-2"
            style={{ background: t.prefs.currentGymId === g.id ? 'color-mix(in srgb, var(--good) 16%, var(--surface2))' : 'var(--surface2)' }}>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold truncate">{g.name}</span>
              {!!gymSummary(g) && <span className="block text-[11px]" style={{ color: 'var(--muted)' }}>{gymSummary(g)}</span>}
            </span>
            <span onClick={(e) => { e.stopPropagation(); setEditing(g); }} className="pf text-[11px] uppercase shrink-0" style={{ color: 'var(--accent-ink)' }}>Edit</span>
          </button>
        ))}
        <button onClick={() => setEditing('new')} className="pixel-box w-full h-11 text-[12px]" style={{ background: 'var(--surface2)' }}>+ Add a gym</button>
        <button onClick={onClose} className="w-full py-3 text-[12px] mt-1" style={{ color: 'var(--muted)' }}>Close</button>
      </div>
      {editing && (
        <GymEditor gym={editing === 'new' ? null : editing} db={db} update={update} onSave={save} onClose={() => setEditing(null)}
          onDelete={(id) => {
            trainUpdate(update, (tr) => { tr.gyms = (tr.gyms || []).filter(x => x.id !== id); });
            setEditing(null);
          }} />
      )}
    </div>
  );
}

// How the app programmes, in one screen. The engine has always worked this way; it just never said
// so, which made it look like it was guessing. Principles rather than names: the evidence base here
// is shared across the coaches who teach it, and putting individuals in the product would read as an
// endorsement nobody has given us.
function HowItWorks({ onBack }) {
  useBackClose(onBack);
  const [openRule, setOpenRule] = useState(0);
  const rows = [
    ['Four weeks, then decide',
      'A programme runs four weeks and you stay on it. Changing things every time a session feels hard is the most reliable way to make no progress at all, because nothing gets long enough to work. Four weeks is enough to know whether something is working and short enough that being wrong costs little.'],
    ['A lighter week when you have earned one',
      'We do not put a light week into every programme on principle. Coaches in strength and physique sports take them roughly every four to eight weeks, and about as often when the athlete needs one as on a fixed schedule. So at the end of a block we look at what actually happened: whether lifts have stopped moving, whether the same sets are costing you more than they did, how much you got to, how close to your ceiling you have been running, and whether you are dieting or short on sleep. If enough of that lines up, we ask for a lighter week. If it does not, you carry on. A deload you have not earned just spends a good week.'],
    ['Volume, in hard sets',
      'Every muscle has three numbers: the least that grows it, the range where growth is best, and the point where fatigue outruns what you can recover from. Your plan aims at the middle band and is never allowed past the top one.'],
    ['Two ways to train, and one of them is the default',
      'Min-max is how the programmes are written. Four to ten hard sets a muscle a week, one or two per movement, and the last set of every movement taken to the point where the weight stops moving. It leans on machines and cables because failing safely is what makes an all-out set a training decision rather than a gamble, and it runs upper, lower, rest, upper, lower, arms, rest on five days a week, or full body, rest, upper, lower, arms on four. The other way is the volume model: more sets, each stopping a rep or two short, climbing week by week. Neither is wrong. If you are eating in a deficit the app will point you at min-max, because there is less recovery to go around down there and low volume holds muscle perfectly well.'],
    ['On min-max, the weight is the progression',
      'There are no sets to add, so the last week looks exactly like the first on paper and everything that changed is on the bar. Every movement runs a rep window: 6 to 8 on a muscle\'s first session of the week, 8 to 10 on its second. Hit the top of the window and the weight goes up by the smallest jump the kit allows. Land inside it and the weight stays and the job is one more rep than last time. Fall under the bottom of it and the weight comes down about ten percent, because a weight you cannot get six reps with is a test rather than a stimulus. Where both sets of a movement are taken to failure, the app puts 15 percent less on the second one: an all-out first set means a second at the same weight would miss the window by three reps.'],
    ['The last set is the one that goes',
      'Not literally every set. Where a movement has two, the first stops a rep short on anything you could get hurt failing - a squat, a press - and goes all the way on isolation, where failing a cable curl costs you nothing. The last set always goes. And a block opens with an easier week, a rep or two further back on everything, which is not a courtesy: it is what lets the five weeks after it be as hard as they are. Six weeks, one easier and five hard, is the shape the method is written for.'],
    ['Stalling is a movement problem, not a volume problem',
      'Three sessions at the same weight for the same reps and the app stops asking for more and offers you a different movement instead. On a normal programme a stall is often a sign to take volume away; on min-max there is no volume to take, and grinding at a lift that has stopped moving is where people get hurt. A biomechanically similar movement resets the progression cycle without resetting your training.'],
    ['Changing a movement between runs',
      'At the end of a programme you can rotate any movement for another way of doing the same job, and the app has an opinion about which ones are worth it. Varying exercises is not a growth lever on its own: head to head, changing them and keeping them produce much the same strength and size. What the reviews do support is that systematic variation helps a little and random variation hurts, and they name the two ways it goes wrong. One is swapping for something that gives the same stimulus. The other is changing too often. So a shortlist is built from movements that share the pattern and the lead muscle, and the number of changes is capped, with anything over the line offered as a choice rather than applied.'],
    ['A swap restarts the number, not the muscle',
      'This is the part worth being clear about, because it is the thing people expect a swap to do and it does not. Progressive overload is a property of the muscle, not the barbell. Changing an incline dumbbell press for the Smith version does not continue your run on it, it restarts the number you were reading the run from. The muscle keeps everything it built. So a rotation says so where the cost is real, the history is kept as one continuous run with the change marked, and the first sessions on a new movement are treated as finding the weight rather than as a step backwards. Early neural adaptation runs two to four weeks, which in a four-week block is a quarter to half of it, so a movement you change is changed at the start and held for the whole block.'],
    ['The big lifts are the expensive ones to change',
      'Which is the opposite of how it feels. Strength is skill as well as stimulus, so the heaviest, most technical movement in each pattern is also the one carrying your clearest read on whether anything is working at all. That one is treated as an anchor: it is never switched on for you, however the evidence reads, and it is always there to switch on yourself if you want to. Accessories cost almost nothing to rotate and are the first thing offered. And a movement being new and sore is not evidence it worked: the first time you do anything you get more soreness from the novelty, which is damage rather than stimulus.'],
    ['Half a set for helping',
      'A movement gives a full set to what it mainly works and half a set to what it assists. It is how a coach counts, and it is what stops a push day looking like it covers your triceps when it does not.'],
    ['Effort in reps left, not "to failure"',
      'Sets are prescribed by how many reps you should have left. Week one leaves about three and that walks down as the programme goes on, so the hardest weeks land when you are ready for them. Somewhere between none and about four reps left captures nearly all of the growth for a fraction of the fatigue that training to failure every set costs.'],
    ['Warm-ups follow your number, they do not set it',
      'The app never puts a working weight in the box. What it will do is build the ramp up to one: type the weight you are aiming for into set one and a warm-up appears above the table, scaled to that load and to the movement. Heavy compounds earn several rungs, isolation earns one easy set at most, and where your plan states how many warm-up sets a movement wants, the author\u2019s number wins. Nothing is logged and nothing is ticked. If you would rather warm up your own way, ignore it and nothing changes.'],
    ['Reps before weight',
      'When you clear the top of the rep range on every set, the weight goes up and the reps reset to the bottom. Before that, the job is another rep. Only after both does the plan add a set.'],
    ['Falling numbers mean less, not more',
      'If a lift stops moving at high volume, the answer is to cut the volume or change the movement. Adding more into a hole is the most common way people stall for months.'],
    ['Where a movement is hard',
      'Some exercises are hardest with the muscle stretched, some in the middle, some at the squeeze. A good week has a mix for each muscle rather than three versions of the same one.'],
    ['What we do not know',
      'Individual variation on all of this is large, and the honest answer to "how much volume do you need" is that it depends on the person more than on any number we could print. Your own bands move as your blocks show what you actually recover from, which matters more than where they started.'],
  ];
  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Back" title={'How your plan is built'} />
      
      <div className="text-[12px] mb-6 leading-snug" style={{ color: 'var(--muted)' }}>
        None of this is guesswork or an AI making it up as it goes. These rules are written into the app, tested, and every number you see comes out of them.
      </div>
      {/* An accordion, one row open at a time, rather than eighteen full-length essay cards stacked
          the whole way down. Every headline is visible at once - the table of contents this page
          never had - and nothing is deleted: the words are exactly what they were, read one at a
          time instead of scrolled past twenty times over. */}
      <Card className="p-0 overflow-hidden mb-4">
        {rows.map(([h, b], i) => (
          <div key={i} style={i ? { borderTop: '2px solid var(--border)' } : null}>
            <button onClick={() => setOpenRule(o => (o === i ? -1 : i))} aria-expanded={openRule === i}
              className="w-full text-left flex items-center justify-between gap-3 px-3.5 py-3.5">
              <span className="text-[13.5px] font-bold">{h}</span>
              <span className="shrink-0" style={{ color: 'var(--muted2)', transform: openRule === i ? 'rotate(90deg)' : 'none', transition: 'transform .12s' }}>
                <Icon.chevron width="16" height="16" />
              </span>
            </button>
            {openRule === i && (
              <div className="px-3.5 pb-4 text-[12px] leading-relaxed fade-in" style={{ color: 'var(--muted)' }}>{b}</div>
            )}
          </div>
        ))}
      </Card>
      <div className="text-[11px] leading-snug mt-2" style={{ color: 'var(--muted2)' }}>
        Where the research is genuinely unsettled we pick the more conservative option. None of it is a substitute for a coach who can watch you lift.
      </div>
    </div>
  );
}

// A small labelled action under an exercise. Four of these replaced four stacked full-width blocks:
// same reach, a quarter of the height, and the set table now starts where your thumb already is.
// Beating your best used to happen in silence. It is the single most motivating thing that occurs in
// a gym and the app said nothing at all, which is a waste of the one moment that is genuinely worth
// celebrating. Rare, earned, and tied to a real number, so it never reads as a participation badge.
// Auto-dismisses, because a modal you have to close mid-set is a punishment, not a reward.
function PRFlash({ pr, db, units, onClose }) {
  const t = tdb(db);
  const ex = Training.byId(pr.exerciseId, t.custom);
  const buddy = db.buddy || {};
  useEffect(() => {
    const h = setTimeout(onClose, 2600);
    return () => clearTimeout(h);
  }, []);
  return (
    <div className="fixed inset-0 z-[92] flex items-center justify-center p-6 pointer-events-none" aria-live="polite">
      <div className="confetti" aria-hidden="true">
        {Array.from({ length: 22 }).map((_, i) => (
          <i key={i} style={{
            left: (5 + i * 4.3) + '%', animationDelay: (i % 6) * 0.16 + 's',
            animationDuration: (1.9 + (i % 4) * 0.3) + 's',
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          }} />
        ))}
      </div>
      <button onClick={onClose} className="pixel-box p-5 text-center fade-in pointer-events-auto max-w-[300px]"
        style={{ background: 'var(--card)', boxShadow: '0 0 0 4px var(--accent)' }}>
        {/* The buddy's real sprite, at its real stage, wearing what the person actually bought it.
            This used to render a bare SpriteSheet pinned to stage 3, so a hatchling flexed like a
            Rexosaur and 180 Amber of Ember Aura was invisible on the one screen that celebrates. */}
        <div className="flex justify-center mb-2">
          <BuddyAvatar buddy={buddy} px={4} />
        </div>
        <div className="pf text-[13px] mb-2" style={{ color: 'var(--accent-ink)' }}>New best</div>
        <div className="text-[15px] font-bold leading-tight mb-1">{ex ? ex.name : 'Personal record'}</div>
        <div className="pf text-[16px] tnum mb-2">{pr.bwKg > 0
            ? (pr.weightKg > 0 ? 'Bodyweight + ' + toDisplayWeight(pr.weightKg, units) + unitLabel(units) : pr.weightKg < 0 ? 'Bodyweight − ' + toDisplayWeight(-pr.weightKg, units) + unitLabel(units) : 'Bodyweight')
            : machineStr(pr.weightKg, Training.loadSpecFor(pr.exerciseId, { gym: currentGym(db), custom: t.custom, prefs: t.prefs }), units)} × {pr.reps}</div>
        <div className="text-[12px]" style={{ color: 'var(--muted)' }}>{pr.label}</div>
      </button>
    </div>
  );
}

/* ---- the send-off -------------------------------------------------------------------------------
   Finishing a session used to be a toast: "14 sets logged. Good work.", sliding past the button you
   had just pressed, and then the Train tab again. That is a flat ending for the hardest hour of
   somebody's day, and it is the one moment in the module where the buddy has something unarguable
   to react to, because the work is already done and nothing is being asked of anybody.

   So the buddy meets you at the door. Game.sessionPraise picks the single thing worth leading with,
   ordered by how rare it is rather than by how good it sounds, and the numbers underneath are the
   ones the session actually produced. One button out. No CTA to do more, no "keep it up tomorrow":
   the session is over, and the last word belongs to what just happened. */
function signOffLine(praise, facts, who, units) {
  if (!praise) return null;
  const k = praise.kind;
  if (k === 'first') return { head: 'Your first one', body: 'That is your first session in the book, ' + praise.sets + ' sets of it. Everything from here has something to be measured against, which is the part most people never get to.' };
  if (k === 'block_done') return { head: 'Programme finished', body: 'That was the last session of ' + (facts.blockName ? '"' + facts.blockName + '"' : 'the programme') + '. Four weeks, all the way through. Go and see what moved before you build the next one.' };
  if (k === 'pr') return { head: praise.prs === 1 ? 'A new best' : praise.prs + ' new bests', body: praise.prs === 1 ? 'You lifted something today you have never lifted before. I was watching.' : 'Two of your movements went past anything you had done before. Days like this are not the norm, so enjoy it.' };
  if (k === 'week_done') return { head: 'Week done', body: 'That is all ' + praise.weekOf + ' sessions this week, in the bag. Weeks like this one are what the programme is actually made of.' };
  if (k === 'big') return { head: 'Heavy day', body: 'You moved about ' + praise.pct + '% more than your usual session today. Eat properly tonight and I will put it to work.' };
  if (k === 'short') return { head: 'In and out', body: praise.sets + (praise.sets === 1 ? ' set' : ' sets') + ' and gone. A short session you actually did beats the perfect one you skipped, every time.' };
  return { head: 'Logged', body: praise.sessionsLast7 >= 3 ? praise.sets + ' sets down, and that is ' + praise.sessionsLast7 + ' sessions this week. You are in a proper rhythm.' : praise.sets + ' sets down and all of it recorded. Get some protein in while you are still warm.' };
}
function SessionSignOff({ db, facts, units, onDone }) {
  useBackClose(onDone);
  const praise = Game.sessionPraise(facts);
  const line = signOffLine(praise, facts, buddyName(db), units);
  const buddy = db.buddy || {};
  const stage = Math.min((buddy.stage != null ? buddy.stage : 0), BUDDY_STAGES.length - 1);
  // Confetti belongs to the genuinely rare ones. On an ordinary Tuesday it would be the participation
  // badge the whole design is trying not to be.
  const party = praise && (praise.kind === 'block_done' || praise.kind === 'pr' || praise.kind === 'first');
  const stat = (label, value) => (
    <div className="flex-1 text-center">
      <div className="pf text-[13px] tnum">{value}</div>
      <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>{label}</div>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.72)' }} role="dialog" aria-modal="true">
      {party && (
        <div className="confetti" aria-hidden="true">
          {Array.from({ length: 22 }).map((_, i) => (
            <i key={i} style={{
              left: (5 + i * 4.3) + '%', animationDelay: (i % 6) * 0.16 + 's',
              animationDuration: (2 + (i % 4) * 0.3) + 's',
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            }} />
          ))}
        </div>
      )}
      <div className="w-full max-w-sm pixel-box fade-in max-h-[88vh] overflow-y-auto" style={{ background: 'var(--card)' }}>
        <div style={{ borderBottom: '3px solid var(--border)', lineHeight: 0 }}>
          {/* Same world as everywhere else. This was a bare sprite on the card's own cream, so the
              one screen you reach by finishing a session showed a buddy standing nowhere - and a
              bought sky, the most visible thing anybody buys, did not appear on it. */}
          <BuddyScene buddy={buddy} stageIndex={stage} px={3} w="100%" h={PROGRESS_WORLD_H} terrarium
            floor={terraFloor(PROGRESS_WORLD_H)} plant shadowW={44} eq={equippedCosmetics(buddy)} />
        </div>
        <div className="p-5">
        <div className="pf text-[11px] text-center mb-2" style={{ color: 'var(--accent-ink)' }}>{(line ? line.head : 'Logged').toUpperCase()}</div>
        <div className="text-[13px] leading-relaxed text-center mb-4">{line ? line.body : 'Session saved.'}</div>

        {/* Tonnage only appears when there is tonnage. A bodyweight session, or one logged without
            weights, would otherwise be handed a celebratory "0 kg moved", which is the app calling
            the work they just did nothing. */}
        <div className="flex items-start gap-1 py-3 mb-4" style={{ borderTop: '2px solid var(--border)', borderBottom: '2px solid var(--border)' }}>
          {stat(facts.sets === 1 ? 'set' : 'sets', facts.sets)}
          {facts.tonnageKg > 0 && stat('moved', fmtTonnage(facts.tonnageKg, units))}
          {stat(facts.minutes === 1 ? 'minute' : 'minutes', facts.minutes)}
          {facts.movementsTotal > 0 && stat('movements', facts.movementsDone + '/' + facts.movementsTotal)}
        </div>

        {/* A record is the one thing here worth its own frame. Named, with the number, because
            "1 PR" is a badge and "Incline dumbbell press, heaviest ever" is the thing you tell
            somebody about. Capped at three: past that it is a list, not a moment. */}
        {(facts.prList || []).map((p, i) => (
          <div key={i} className="pixel-box p-3 mb-2 text-[12px] leading-snug"
            style={{ borderColor: 'var(--good)', background: 'var(--card)', color: 'var(--good-ink)' }}>
            <span className="font-bold">{p.name}</span> · {p.label}
          </div>
        ))}

        {/* What you actually lifted, movement by movement.

            STACKED, not two columns. It was a name on the left and every set on the right, and the
            set list is the one thing here with no upper bound: four sets of a compound come to
            "62.5kg x 10 · 62.5kg x 10 · 62.5kg x 9 · 62.5kg x 9", which is far wider than half a
            phone. The number column was `shrink-0`, so it took the whole row and left the name a
            column about one character wide - and because the app sets `overflow-wrap: break-word` on
            this size, the name did not overflow, it WRAPPED, one letter per line, into a fifteen-line
            tower with the weights running off the edge beside it. A row whose right-hand side has no
            natural width cannot be a row; the two facts go one above the other, where each gets the
            full width and the long one wraps like the sentence it is. */}
        {(facts.movements || []).length > 0 && (
          <div className="pixel-box mb-4" style={{ background: 'var(--card)' }}>
            {facts.movements.map((m, i) => (
              <div key={i} className="px-3 py-2.5" style={i ? { borderTop: '2px solid var(--track)' } : null}>
                <div className="text-[12px] leading-snug font-bold" style={{ color: m.logged ? 'var(--text)' : 'var(--muted2)' }}>{m.name}</div>
                <div className="text-[11px] tnum leading-snug mt-0.5" style={{ color: 'var(--muted)' }}>{m.detail}</div>
              </div>
            ))}
          </div>
        )}

        {/* The one place the streak is worth mentioning: a session is an active day now, and the
            person who trained instead of logging their dinner should be told their run is safe. */}
        <div className="text-[11px] text-center mb-4 leading-snug" style={{ color: 'var(--muted2)' }}>
          Today counts toward your streak.
        </div>
        <button onClick={onDone} className="pixel-btn w-full h-14 font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Done</button>
        </div>
      </div>
    </div>
  );
}

// A short rising fanfare. Deliberately different from the rest-timer beep: one says "go", this says
// "you have never done that before", and they should never be mistaken for one another.
function prFanfare(prefs) {
  if (prefs && prefs.restSound === false) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [[0, 523], [0.09, 659], [0.18, 784], [0.29, 1047]].forEach(([at, freq]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.1, ctx.currentTime + at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.22);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.26);
    });
    setTimeout(() => { try { ctx.close(); } catch (_) {} }, 1200);
  } catch (_) {}
}

// ---- the character sheet ------------------------------------------------------------------------
// The coverage panel was already a row of bars that looked exactly like RPG stats, so this leans all
// the way in: your buddy has four stats and every one of them comes out of sets you actually logged.
// Nothing is awarded for opening the app. That is the difference between a number that means
// something and a badge that does not.
function StatSheet({ db, onBack }) {
  useBackClose(onBack);
  const t = tdb(db);
  const units = t.prefs.units;
  const buddy = db.buddy || {};
  const stats = Training.statSheet(t.logs, {
    bodyweightKg: (db.profile && db.profile.weightKg) || 75,
    targets: trainTargets(db), custom: t.custom,
  });
  const name = buddy.name || 'Your buddy';
  const rows = [
    ['str', 'Strength', 'How much of the four big movement patterns you have built, against your bodyweight. Missing one costs you here.'],
    ['pow', 'Power', 'Your single best lift, against your bodyweight.'],
    ['end', 'Endurance', 'How much work you get through in a week, and how much of it lives in the higher rep ranges.'],
    ['bal', 'Balance', 'How evenly the work is spread across your body. The only stat you can raise without lifting anything heavier.'],
  ];
  const untrained = t.logs.length === 0;

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title="Stats" />
      <div className="pf text-[11px] uppercase mb-1.5" style={{ color: 'var(--muted)', letterSpacing: '0.14em' }}>What the training adds up to</div>
      <h1 className="pf text-lg mb-4">Stats</h1>

      <Card className="p-0 overflow-hidden mb-4">
        <CardHead title={name + ' · overall'} />
        <div className="p-4 text-center">
          {/* The character sheet is the buddy's own screen, so it shows the buddy: its stage, its
              colourway and its terrarium, not a stage-3 stand-in with the cosmetics stripped off. */}
          <div className="flex justify-center mb-2">
            <BuddyScene buddy={buddy} stageIndex={Math.min(buddy.stage || 0, BUDDY_STAGES.length - 1)}
              px={4} w={150} h={112} floor={26} spriteBottom={6} shadowW={62} eq={equippedCosmetics(buddy)} />
          </div>
          <div className="pf text-[30px] mb-2" style={{ color: 'var(--accent-ink)' }}>{stats.overall}</div>
          <div className="text-[12px] leading-relaxed" style={{ color: 'var(--muted)' }}>Worked out from what you have actually lifted, against your bodyweight. It moves slowly and it does not lie.</div>
        </div>
      </Card>

      {untrained ? (
        <Card className="p-4">
          <div className="text-[13px] mb-1">Nothing to measure yet.</div>
          <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
            Log a session and these fill in. Every one of them comes from real sets, so none of them move until you do.
          </div>
        </Card>
      ) : (
        // Ruled between the four, per the design. Stacked with nothing but whitespace, a bar and its
        // explanation drifted towards the bar below it and the four read as one long column.
        <Card className="p-0 overflow-hidden mb-4">
          {rows.map(([k, label, why], i) => (
            <div key={k} className="p-3.5" style={i ? { borderTop: '2px solid var(--border)' } : null}>
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <span className="pf text-[11px] uppercase" style={{ letterSpacing: '0.14em' }}>{label}</span>
                <span className="pf text-[13px] tnum" style={{ color: 'var(--accent-ink)' }}>{stats[k]}</span>
              </div>
              {/* Segmented, so it reads as a Game Boy power bar rather than a progress spinner. The
                  frame and the ink hairlines are the house meter, same as everywhere else. */}
              <div className="flex gap-[1px] mb-2" style={{ border: '2px solid var(--border)', background: 'var(--border)' }}>
                {Array.from({ length: 20 }, (_, j) => (
                  <span key={j} className="flex-1" style={{ height: 11, background: j * 5 < stats[k] ? 'var(--accent)' : 'var(--track)' }} />
                ))}
              </div>
              <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>{why}</div>
            </div>
          ))}
        </Card>
      )}

      {!untrained && (
        <Card className="p-0 overflow-hidden">
          <CardHead title="Behind the numbers" />
          <div className="flex items-baseline justify-between gap-3 px-3.5 py-2.5 text-[13px]">
            <span>Best single lift</span>
            <span className="pf text-[11px] tnum shrink-0" style={{ color: 'var(--accent-ink)', letterSpacing: '0.06em' }}>{toDisplayWeight(stats.bestLiftKg, units)}{unitLabel(units)} est. 1RM</span>
          </div>
          <div className="flex items-baseline justify-between gap-3 px-3.5 py-2.5 text-[13px]" style={{ borderTop: '2px solid var(--border)' }}>
            <span>Hard sets a week</span>
            <span className="pf text-[11px] tnum shrink-0" style={{ color: 'var(--accent-ink)', letterSpacing: '0.06em' }}>{stats.setsPerWeek}</span>
          </div>
          {Object.keys(stats.patterns).length > 0 && Object.keys(stats.patterns).map(p => (
            <div key={p} className="flex items-baseline justify-between gap-3 px-3.5 py-2.5 text-[13px]" style={{ borderTop: '2px solid var(--border)' }}>
              <span>
                {{ squat: 'Best squat pattern', hinge: 'Best hinge', horizPress: 'Best press', vertPull: 'Best pull-up or pulldown' }[p] || p}
              </span>
              <span className="pf text-[11px] tnum shrink-0" style={{ color: 'var(--accent-ink)', letterSpacing: '0.06em' }}>{toDisplayWeight(stats.patterns[p], units)}{unitLabel(units)}</span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

// A list of things you can do, as a sheet. The grid of chunky boxes this replaced was crammed two
// across in the middle of the card you were working in, so it read as part of the layout rather than
// as a menu, and there was no room for any of the options to say what they actually did.
function ActionSheet({ title, kicker, actions, onClose, children }) {
  useBackClose(onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label="Options" className="fixed inset-0 z-[86] bg-black/70 flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="w-full max-w-sm pixel-box fade-in max-h-[80vh] overflow-y-auto" style={{ background: 'var(--card)' }} onClick={e => e.stopPropagation()}>
        {/* Everything in this app is set in a pixel face, which runs about a full em per character.
            A 13px label that would be one comfortable line in a normal typeface wraps to two here
            and turns a six-item menu into a full-screen scroll, so the sizes are a step down from
            what they would otherwise be. */}
        {/* The kicker is the pixel-font part and it is always a fixed string; the title underneath is
            whatever the movement or session happens to be called, in the body face. Six sheets here
            were passing a name the library holds - two of them passing two, joined by "instead of" -
            into a face that runs a full em per character and has no narrow forms. */}
        <div className="px-4 pt-4 pb-2">
          <div className="pf text-[11px] uppercase" style={{ color: 'var(--muted)' }}>{kicker || 'Options'}</div>
          {title && <div className="text-[13.5px] font-semibold leading-tight mt-1">{title}</div>}
        </div>
        {/* Free-form content between the title and the action list, for the rare sheet that needs a
            field rather than a row of choices (session notes is the one caller). Every other sheet
            passes nothing and this renders nothing. */}
        {children && <div className="px-4 pb-3">{children}</div>}
        {/* Two things this list has to get right, both of them from the same finding: a consequential
            option sitting flush against a benign one gets picked by accident (NN/g, "Dangerous UX:
            Consequential Options Close to Benign Options").
            1. A destructive row is separated by a real gap, not just coloured red, so the tap that
               lands one row low from "Move down" lands in the gap rather than on "Take it out".
            2. `keepOpen` leaves the sheet up after the tap, for actions that are meant to be repeated.
               Reordering a six-movement session by closing the menu every time is fifteen taps, and
               menu-driven reorder is the ACCESSIBLE alternative to dragging, so it has to not be
               punishing to use. */}
        {(actions || []).filter(Boolean).map((a, i) => {
          const prev = (actions || []).filter(Boolean)[i - 1];
          const opensGap = a.danger && prev && !prev.danger;
          return (
            <button key={i} disabled={a.disabled}
              onClick={() => { if (!a.keepOpen) onClose(); if (a.onClick) a.onClick(); }}
              className="w-full text-left px-4 py-3"
              style={{
                borderTop: '2px solid var(--border)',
                marginTop: opensGap ? 12 : 0,
                color: a.disabled ? 'var(--muted2)' : (a.danger ? 'var(--danger)' : 'var(--text)'),
                opacity: a.disabled ? 0.5 : 1,
              }}>
              <span className="block text-[12px] font-semibold leading-tight">{a.label}</span>
              {a.sub && <span className="block text-[11px] mt-1 leading-snug" style={{ color: 'var(--muted)' }}>{a.sub}</span>}
            </button>
          );
        })}
        <button onClick={onClose} className="w-full px-4 py-3 text-[12px]" style={{ borderTop: '2px solid var(--border)', color: 'var(--muted)' }}>Cancel</button>
      </div>
    </div>
  );
}

// Placeholder rows while something loads. "Loading..." as a line of text reads as a screen that has
// gone wrong; an outline of the shape that is coming reads as a screen that is working.
function SkeletonRows({ n = 3 }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="pixel-box p-4 mb-4" style={{ background: 'var(--card)', opacity: 0.55 }}>
          <div className="h-3 mb-2" style={{ background: 'var(--track)', width: (55 + (i % 3) * 12) + '%', animation: 'fade 1.1s ease-in-out infinite alternate' }} />
          <div className="h-2 mb-4" style={{ background: 'var(--track)', width: (30 + (i % 2) * 15) + '%', animation: 'fade 1.1s ease-in-out infinite alternate' }} />
          <div className="flex gap-1">
            {[0, 1, 2].map(k => <div key={k} className="h-2 flex-1" style={{ background: 'var(--track)', animation: 'fade 1.1s ease-in-out infinite alternate' }} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---- PROGRESS -----------------------------------------------------------------------------------
 * "Am I getting stronger?" - the question the module could not answer.
 *
 * It was split across two screens and landed on neither. History's first tab listed your BESTS,
 * which is a progress question filed under the record of what happened. Stats answered it with four
 * 0-100 scores against bodyweight which, by their own copy, "move slowly and do not lie" - so
 * nothing changed between visits and not one of them named a lift you could do something about.
 *
 * This is the literal answer instead: estimated 1RM per movement, over the last eight sessions, and
 * which way it is going. The arithmetic is `Training.liftTrends`; the screen only draws it.
 *
 * Ordered by what has STOPPED rather than alphabetically, because the list is not the point. Two or
 * three stalled lifts are the only rows in the module that ask you to decide something, and burying
 * them under twenty that are fine is how a progress screen becomes wallpaper.
 */
function LiftSpark({ series, tone }) {
  // Drawn to ONE fixed range for every row - a sixteen percent swing spans the box - rather than
  // stretched to each lift's own min and max. Per-row normalisation makes a lift that moved a
  // kilogram in two months climb as steeply as one that added thirty, so the picture argues against
  // the number printed beside it, on the screen whose whole job is showing what moves.
  const w = 84, h = 28, FULL = 0.16;
  const v0 = series[0] || 1;
  const mid = h / 2;
  const pts = series.map((v, i) => {
    const x = +(i * (w - 4) / Math.max(1, series.length - 1) + 2).toFixed(1);
    const frac = Math.max(-1, Math.min(1, (v / v0 - 1) / FULL));
    return x + ',' + (+(mid - frac * (mid - 3)).toFixed(1));
  });
  const [lx, ly] = pts[pts.length - 1].split(',');
  return (
    <svg width={w} height={h} viewBox={'0 0 ' + w + ' ' + h} aria-hidden="true" style={{ display: 'block' }}>
      <line x1="2" y1={mid} x2={w - 2} y2={mid} stroke="var(--track)" strokeWidth="1" />
      <polyline points={pts.join(' ')} fill="none" stroke={tone} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      <rect x={+lx - 2} y={+ly - 2} width="4" height="4" fill={tone} />
    </svg>
  );
}

function TrainProgress({ db, onBack, onOpenExercise, go, onTab }) {
  useBackClose(onBack);
  const t = tdb(db);
  const units = t.prefs.units;
  const today = Store.todayISO();
  const trends = Training.liftTrends(t.logs, { custom: t.custom });
  const [q, setQ] = useState('');
  const [lookAll, setLookAll] = useState(false);
  const buddy = db.buddy || {};

  const row = (r, i) => {
    const tone = r.state === 'down' ? 'var(--danger)' : r.state === 'stuck' ? 'var(--warn)'
      : r.state === 'up' ? 'var(--good)' : 'var(--muted2)';
    const ink = r.state === 'down' ? 'var(--danger-ink)' : r.state === 'stuck' ? 'var(--warn-ink)'
      : r.state === 'up' ? 'var(--good-ink)' : 'var(--muted)';
    return (
      <button key={r.exerciseId} onClick={() => onOpenExercise(r.exerciseId)}
        className="w-full text-left px-3.5 py-3 flex items-center gap-3"
        style={i ? { borderTop: '2px solid var(--track)' } : null}>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-semibold leading-tight">{r.name}</span>
          <span className="block text-[12px] tnum mt-0.5" style={{ color: 'var(--muted)' }}>
            {(() => { const sp = Training.loadSpecFor(r.exerciseId, { gym: currentGym(db), custom: t.custom, prefs: t.prefs }); if (sp.unit === 'pin') return 'pin machine'; if (r.metric === 'bestSet') return r.topKg > 0 ? 'best set ' + Training.toMachine(r.topKg, sp) + machineSuffix(sp, units) + ' × ' + r.topReps : 'best set ' + r.topReps + ' reps'; const w = Object.assign({}, sp, { perSide: false }); return Training.toMachine(r.e1rm, w) + machineSuffix(w, units) + ' est. 1RM'; })()} · {r.sessions} {r.sessions === 1 ? 'session' : 'sessions'}
          </span>
          {r.state === 'stuck' && (
            <span className="block text-[11px] mt-1 leading-snug" style={{ color: ink }}>
              No new best in {Math.min(3, r.sessions)} sessions.
            </span>
          )}
          {r.state === 'down' && (
            <span className="block text-[11px] mt-1 leading-snug" style={{ color: ink }}>
              {/* relativeDay returns "Yesterday" or "16 Aug"; lower-casing the lot to fit mid-sentence
                  turned the month into "16 aug." Start the clause instead. */}
              Going backwards. {relativeDay(r.lastISO, today)} was the last time.
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <LiftSpark series={r.series} tone={tone} />
          <span className="block pf text-[11px] tnum mt-1" style={{ color: ink, letterSpacing: '0.04em' }}>
            {r.deltaPct > 0 ? '+' : ''}{r.deltaPct}%
          </span>
        </span>
      </button>
    );
  };

  const needle = q.trim().toLowerCase();
  const found = needle ? trends.rows.filter(r => r.name.toLowerCase().indexOf(needle) !== -1) : [];
  // The three biggest gains. Not a leaderboard - the evidence behind the sentence at the top, so the
  // claim is checkable without scrolling a list of twenty-eight.
  const movers = trends.up.slice().sort((a, b) => b.deltaPct - a.deltaPct).slice(0, 3);

  const HEAD = {
    yes: ['Yes', 'var(--good)', 'var(--good-ink)', '#e6efe9'],
    mostly: ['Yes, mostly', 'var(--good)', 'var(--good-ink)', '#e6efe9'],
    mixed: ['Some of it', 'var(--warn)', 'var(--warn-ink)', 'color-mix(in srgb, var(--warn) 12%, var(--surface2))'],
    stalling: ['Not at the moment', 'var(--warn)', 'var(--warn-ink)', 'color-mix(in srgb, var(--warn) 12%, var(--surface2))'],
  }[trends.verdict] || [];

  return (
    <div className="fade-in">
      <SubHeader back={onBack} backLabel="Train" title="History" />
      {onTab && <div className="mb-4"><Seg value="lifts" onChange={onTab} options={[{ v: 'sessions', l: 'Sessions' }, { v: 'lifts', l: 'Lifts' }]} /></div>}

      {trends.rows.length === 0 ? (
        <Card className="p-4">
          <div className="text-[13px] mb-1">Not enough logged yet.</div>
          <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
            A movement shows up here once you have trained it three times. Two points is not a trend,
            and a screen that called one session's difference progress would be teaching you to read noise.
          </div>
        </Card>
      ) : (<>
        {/* ---- THE ANSWER ----
            This screen exists to answer a question, so it answers it, in a sentence, before showing
            any evidence. The version this replaces opened on three stacked lists of twenty-eight
            movements and left the reader to work the answer out of them - which is a dataset, not an
            answer, and it is the same fault that made History hard to navigate. */}
        {/* THE BUDDY SAYS IT, and it is TALKING rather than posing.
            A whole animal in a drawn terrarium was a third of the fold before the reader reached a
            single lift - on the one screen whose complaint was that the answer got buried. The head
            leans over the top edge of what it is saying instead: the overlap is what makes it read
            as a character rather than an avatar in a row, and it costs about half the height.

            The world is not lost, it moved to where the buddy LIVES - Today, the Play hub and the
            session sign-off all draw the full terrarium. A bought sky still tints the backdrop here,
            because scenery somebody paid for should not vanish on the screen that crops in. */}
        <div className="relative mb-4" style={{ paddingTop: 26 }}>
          <div className="absolute" style={{ left: 14, top: 0, zIndex: 2, border: '3px solid var(--border)', lineHeight: 0 }}>
            <BuddyHead buddy={buddy} size={58} />
          </div>
          <Card className="p-0 overflow-hidden">
            <div className="px-3.5 pt-6 pb-3.5" style={{ background: HEAD[3] }}>
              {/* The name sits opposite the head so the two never collide, whatever the buddy is
                  called and however wide its frame is. */}
              <div className="pf text-[11px] uppercase text-right mb-2" style={{ color: HEAD[2], letterSpacing: '0.12em' }}>
                {buddyName(db)} · {HEAD[0]}
              </div>
              <div className="text-[13.5px] leading-relaxed">
                <b>{trends.upCount} of your {trends.total}</b> movements have gone up over the last eight sessions.
                {trends.best ? <> Your biggest gain is <b>{trends.best.name.toLowerCase()}</b>, up {trends.best.deltaPct}%.</> : null}
              </div>
            </div>
          </Card>
        </div>

        {/* The exceptions, in full and never folded. They are the only rows in the module that ask
            you to decide something, and there are almost never more than a handful. */}
        {/* The exceptions. Usually a handful, and shown in full when they are - but a bad block can
            produce a dozen, and a dozen is the wall this screen was rebuilt to avoid. Five, then a
            fold: enough to see it is not one rogue lift, not so many that the answer above scrolls
            away. */}
        {trends.needsLook.length > 0 && (
          <Card className="p-0 mb-4 overflow-hidden box-warn">
            <CardHead title={trends.needsLook.length === 1 ? 'The one that has not' : 'The ' + trends.needsLook.length + ' that have not'}
              right="worth a look" />
            {(lookAll ? trends.needsLook : trends.needsLook.slice(0, 5)).map(row)}
            {!lookAll && trends.needsLook.length > 5 && (
              <button onClick={() => setLookAll(true)} className="w-full text-left px-3.5 py-3.5 text-[12px]"
                style={{ borderTop: '2px solid var(--track)', color: 'var(--accent-ink)' }}>
                Show the other {trends.needsLook.length - 5} ›
              </button>
            )}
          </Card>
        )}

        {/* Browsing is a search, not a list. Twenty-eight rows of "up 18%" is an inventory; anybody
            who wants a specific movement knows its name. */}
        {/* The same plain framed input History uses. There is no search glyph in the pixel set and
            inventing one for this screen alone would give the module two search fields that do not
            look alike. */}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Look up any movement"
          className="w-full pixel-box px-3 h-12 text-[14px] mb-4" style={{ background: 'var(--surface2)', color: 'var(--text)' }} />

        {needle ? (
          found.length ? (
            <Card className="p-0 mb-4 overflow-hidden">
              <CardHead title={found.length + (found.length === 1 ? ' match' : ' matches')} right={'"' + q.trim() + '"'} />
              {found.map(row)}
            </Card>
          ) : (
            <div className="text-[12.5px] py-6 text-center mb-4" style={{ color: 'var(--muted)' }}>
              Nothing trained three times matching "{q.trim()}".
            </div>
          )
        ) : movers.length > 0 && (
          <Card className="p-0 mb-4 overflow-hidden">
            <CardHead title="Biggest movers" right={'top ' + movers.length} />
            {movers.map(row)}
          </Card>
        )}
      </>)}


    </div>
  );
}
