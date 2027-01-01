/* THE CAMERA (design-plans/52). One screen for every camera in the app: the smart one behind the
   middle button, barcode, label, a plate that has arrived, a meal and the fridge. The picture on top,
   the buddy's one line under it, then the controls with the gold shutter in the middle.
   Each camera is the same `CameraScreen` told what to say, how to frame it and what it can do. */

/* The free AI logs a photo can still spend, or null when there is no limit. */
function aiLeftNow() {
  if (typeof window === 'undefined' || window.MISPREMIUM === true || window.MAICALLS == null) return null;
  return Math.max(0, FREE_AI_MONTHLY - window.MAICALLS) + (window.MBONUSAI || 0);
}
/* Where a barcode sits on the screen, from where it sits in the video frame (drawn object-cover). */
function codeBox(b, vw, vh, w, h) {
  if (!b || !(b.width > 0) || !vw || !vh) return null;
  const s = Math.max(w / vw, h / vh), pad = 14;
  const l = Math.max(8, b.x * s - (vw * s - w) / 2 - pad), t = Math.max(8, b.y * s - (vh * s - h) / 2 - pad);
  return { left: l, top: t, width: Math.max(56, Math.min(w - 8 - l, b.width * s + pad * 2)), height: Math.max(56, Math.min(h - 8 - t, b.height * s + pad * 2)) };
}
/* The buddy at one size whatever its stage, so the line beside it always starts in the same place. */
function CamBuddy({ buddy }) {
  const b = buddy || {}, grown = buddyStageSprite(b.stage || 0, b).group === 'base';
  return <span className="cam-bud" aria-hidden="true"><BuddyAvatar buddy={b} px={2.2 / (grown ? stageScale(b.stage || 0) : 1)} /></span>;
}
function CamFrame({ shape = 'full', box }) {
  return <div className={'cam-frame ' + (box ? 'on' : shape)} style={box || undefined} aria-hidden="true"><i /><i /><i /><i /></div>;
}
function CamSide({ icon, label, onClick, upload, multiple }) {
  const Ic = Icon[icon];
  const body = <><Ic width="24" height="24" /><span>{label}</span></>;
  if (!upload) return <button type="button" className="cam-side" onClick={onClick}>{body}</button>;
  return <label className="cam-side">{body}<CamInput upload={upload} multiple={multiple} /></label>;
}
function CamInput({ upload, multiple }) {
  return <input type="file" accept="image/*" multiple={!!multiple} className="sr-only" aria-label="Upload a photo"
    onChange={e => { const fs = Array.from(e.target.files || []); e.target.value = ''; if (fs.length) upload(fs); }} />;
}
/* WHY THERE IS NO PICTURE. 'blocked' was refused (by the person, the browser or the phone), 'nocam' has
   no camera to give, 'failed' is anything else: another app holding it, or a start that didn't take. */
function cameraErrKind(e) {
  const n = (e && e.name) || '';
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'blocked';
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return 'nocam';
  return 'failed';
}
/* The taps that turn the camera on, for the browser they are in. Pure, like installWay. A page can't open
   the phone's settings or ask past a refusal, so the steps have to be right. Settings moved on iOS 18,
   so they are searched for rather than walked to. null when there is nothing to change. */
function cameraSteps(env, err, tries) {
  if (err !== 'blocked' && err !== 'nocam') return null;
  const ua = env.ua || '', { os, way } = installWay(env), ios = os === 'iphone' || os === 'ipad';
  const google = /GSA\//i.test(ua);
  // Inside another app (Instagram, Facebook) the camera is that app's to refuse.
  if (way === 'inapp' && !google) return ['Open ' + (ios ? 'Safari' : 'Chrome') + '.', 'Go to macrosaurus.com.', 'Open the camera and tap Allow.'];
  if (err === 'nocam') return null;
  const last = tries > 0 ? 'Close Macrosaurus fully, then open it again.' : 'Come back and tap Try again.';
  if (ios) {
    const name = google ? 'Google' : /CriOS/i.test(ua) ? 'Chrome' : /FxiOS/i.test(ua) ? 'Firefox' : /EdgiOS/i.test(ua) ? 'Edge'
      : /DuckDuckGo/i.test(ua) ? 'DuckDuckGo' : way === 'ios-other' ? 'your browser' : 'Safari';
    return ['Open your ' + (os === 'ipad' ? 'iPad' : 'iPhone') + '\u2019s Settings and search for ' + name + '.',
      name === 'Safari' ? 'Tap Camera and choose Allow.' : 'Turn Camera on.', last];
  }
  if (os === 'android' && google) return ['Open your phone\u2019s Settings, then Apps, then Google.', 'Tap Permissions and allow Camera.', last];
  if (os === 'android' && env.standalone) return ['Hold the Macrosaurus icon and tap App info.', 'Tap Permissions and allow Camera.', last];
  return ['Tap the icon beside the web address.', 'Open Permissions and allow Camera.', last];
}
function cameraEnv() {
  return { ua: navigator.userAgent, platform: navigator.platform, touch: navigator.maxTouchPoints || 0, standalone: isStandalonePWA() };
}
/* title, line   the bar and what the buddy says while it waits
   frame         'full' | 'tall' (a label) | 'wide' (a barcode)
   onPhotos      gets the files; leave it out and the shutter only reads barcodes
   onBarcode     turns on the barcode reader; `steady` is how many reads running must agree
   onSearch      the way out to typing it instead
   alt           { icon, label, onClick }: takes Upload's place on the left
   reading       what it is busy with. The picture holds still and the only control is Cancel
   note          said in place of `line` until something else happens
   ask           { line, main, other }: a question with one or two answers. The picture holds still
   ignore        a barcode not to read again
   zoom          offers 2x where the lens has it: for small print, not for plates
   aiLeft, foot  the cost line; `foot` replaces it
 */
function CameraScreen({ buddy, title, line, frame = 'full', onPhotos, onBarcode, steady = 1, onSearch, alt, onClose, reading, onCancelRead, note, ask, ignore, zoom, aiLeft, foot, tip, multiple, fileName = 'photo.jpg' }) {
  useBackClose(reading && onCancelRead ? onCancelRead : onClose);
  const videoRef = useRef(null); const viewRef = useRef(null);
  const { err, ready, asking, tries, retry, hasTorch, torch, toggleTorch, canZoom, zoomed, toggleZoom } = useCaptureCamera(videoRef);
  const [holding, setHolding] = useState(false);   // letting autofocus settle
  const [blur, setBlur] = useState(null);          // a soft shot awaiting retake or use
  const [still, setStill] = useState(null);        // the shot being read
  const [box, setBox] = useState(null);            // where the barcode was
  const [miss, setMiss] = useState('');
  const det = useRef(null); const alive = useRef(true);
  const busy = useRef(false); busy.current = holding || !!blur || !!reading || !!ask;
  const hold = !!reading || !!ask; const not = useRef(''); not.current = ignore || '';
  const found = useRef(onBarcode); found.current = onBarcode;
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => () => { if (still) URL.revokeObjectURL(still); }, [still]);
  // The picture holds still while something is read, and moves again if that is cancelled.
  useEffect(() => {
    if (!reading) { setStill(null); setBox(null); }
    const v = videoRef.current; if (!v || !ready) return;
    try { if (hold) v.pause(); else { const p = v.play(); p && p.catch && p.catch(() => {}); } } catch (_) {}
  }, [!!reading, hold, ready]);
  // A code that was read and then cancelled is left alone until it has been out of the picture a while.
  const skip = useRef('');
  const hit = (c) => {
    skip.current = c.rawValue;
    try { if (navigator.vibrate) navigator.vibrate(40); } catch (_) {}   // felt, not looked for (Android)
    const v = videoRef.current;
    if (v) setBox({ b: c.boundingBox, vw: v.videoWidth, vh: v.videoHeight });
    found.current(c.rawValue);
  };
  // Placed from the picture's size as it is now: the camera opens inside a sheet that is still rising.
  const [view, setView] = useState(null);
  useEffect(() => {
    const el = viewRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const at = reading && box && view ? codeBox(box.b, box.vw, box.vh, view.w, view.h) : null;
  // The reader is loaded beside the camera, never in front of it: if it can't load, the shutter works.
  const reads = !!onBarcode;
  useEffect(() => {
    if (!ready || !reads) return;
    let dead = false, timer = null, last = '', n = 0, gone = 0;
    (async () => {
      try { await ensureBarcodeDetector(); det.current = new window.BarcodeDetector({ formats: BARCODE_FORMATS }); }
      catch (_) { if (!dead && !onPhotos) setMiss('I can\u2019t read barcodes on this phone. Try the label or search.'); return; }
      const tick = async () => {
        if (dead) return;
        const v = videoRef.current;
        if (busy.current) { last = ''; n = 0; }
        else if (v && v.readyState >= 2 && v.videoWidth) {
          try {
            const codes = await det.current.detect(v);
            if (dead) return;
            let code = codes && codes.length ? codes[0].rawValue : '';
            gone = code ? 0 : gone + 1; if (gone > 5) skip.current = '';
            if (code && (code === skip.current || code === not.current)) code = '';
            n = code && code === last ? n + 1 : code ? 1 : 0; last = code;
            if (code && n >= steady && !busy.current) { last = ''; n = 0; hit(codes[0]); }
          } catch (_) { /* a frame it couldn't read: try the next */ }
        }
        if (!dead) timer = setTimeout(tick, 180);
      };
      tick();
    })();
    return () => { dead = true; clearTimeout(timer); };
  }, [ready, reads]);

  const none = !!onPhotos && aiLeft != null && aiLeft <= 0;
  const upsell = () => { try { window.MPAYWALL && window.MPAYWALL({ type: 'free_limit' }); } catch (_) {} };
  const use = (files) => { setBlur(null); setMiss(''); try { setStill(URL.createObjectURL(files[0])); } catch (_) {} onPhotos(files); };
  const upload = onPhotos ? (fs) => { if (none) upsell(); else use(fs); } : null;
  function grab() {
    const v = videoRef.current; if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const sharp = frameSharpness(c);
    c.toBlob(b => {
      if (!b || !alive.current || busy.current) return;
      const file = new File([b], fileName, { type: 'image/jpeg' });
      if (sharp < BLUR_FLOOR) { setBlur(file); setStill(URL.createObjectURL(file)); } else use([file]);
    }, 'image/jpeg', 0.9);
  }
  async function readNow() {
    const v = videoRef.current; if (!v || !v.videoWidth || !det.current) return;
    let codes = []; try { codes = await det.current.detect(v); } catch (_) {}
    if (!alive.current || busy.current) return;
    if (codes && codes.length) hit(codes[0]); else setMiss('Missed it. Hold steady and get a bit closer.');
  }
  const shoot = () => {
    if (none) { upsell(); return; }
    if (!onPhotos) { readNow(); return; }
    setHolding(true); setTimeout(() => { if (!alive.current) return; setHolding(false); busy.current = false; grab(); }, 350);
  };
  const retake = () => { setBlur(null); setStill(null); };

  const steps = err ? cameraSteps(cameraEnv(), err, tries) : null;
  const again = err === 'blocked' || err === 'failed';
  const way = again ? 'cam-btn' : 'cam-btn gold';   // one gold button: Try again, when that can work
  const says = reading ? reading : ask ? ask.line : blur ? 'That came out blurry. Shall we try again?'
    : err === 'failed' ? 'The camera didn\u2019t start. Another app may be using it.'
    : err ? (steps ? (err === 'blocked' ? 'I can\u2019t see! Here\u2019s how to turn the camera on.' : 'This app won\u2019t lend me its camera. Here\u2019s the way round.')
      : onPhotos ? 'There\u2019s no camera here. Upload a photo instead.' : 'There\u2019s no camera here. Try another way.')
    : asking && !ready ? 'Tap Allow if your phone asks, so I can see.'
    : holding ? 'Hold still\u2026' : miss || note || (none ? (reads ? 'Barcodes are still free. Photos come back on the 1st.' : 'You\u2019re out of free photos until the 1st.') : line);
  const cost = foot || (!onPhotos ? (reads ? 'Barcodes are free.' : null) : aiLeft == null ? null
    : <><span className="num text-[14px]" style={{ color: 'var(--text)' }}>{aiLeft}</span>{' free AI ' + (aiLeft === 1 ? 'log' : 'logs') + ' left.' + (reads && !none ? ' Barcodes are free.' : '')}</>);
  const left = none ? <CamSide icon="star" label="Go unlimited" onClick={upsell} /> : alt ? <CamSide {...alt} /> : upload ? <CamSide icon="photo" label="Upload" upload={upload} multiple={multiple} /> : <span />;
  const right = onSearch ? <CamSide icon="search" label="Search" onClick={onSearch} /> : <span />;
  let controls;
  if (reading) controls = onCancelRead ? <button type="button" className="cam-btn" onClick={onCancelRead}>Cancel</button> : null;
  else if (ask) controls = <>{ask.other && <button type="button" className="cam-btn" onClick={ask.other.onClick}>{ask.other.label}</button>}<button type="button" className="cam-btn gold" onClick={ask.main.onClick}>{ask.main.label}</button></>;
  else if (blur) controls = <><button type="button" className="cam-btn" onClick={() => use([blur])}>Use it anyway</button><button type="button" className="cam-btn gold" onClick={retake}>Retake</button></>;
  else if (err) controls = <>
    {upload && !none ? <label className={way}>{again ? 'Upload' : 'Upload a photo'}<CamInput upload={upload} multiple={multiple} /></label>
      : none ? <button type="button" className={way} onClick={upsell}>Go unlimited</button>
      : alt ? <button type="button" className={way} onClick={alt.onClick}>{alt.label}</button>
      : !again ? <button type="button" className={way} onClick={onClose}>Go back</button> : null}
    {again && <button type="button" className="cam-btn gold" onClick={retry}>Try again</button>}
    {onSearch && right}</>;
  else controls = <div className="cam-trio">{left}
    <button type="button" className={'cam-shutter' + (none ? ' off' : '')} onClick={shoot} disabled={!ready || holding}
      aria-label={none ? 'Take photo. No free AI logs left' : onPhotos ? 'Take photo' : 'Read the barcode now'}><Icon.cam width="36" height="36" /></button>
    {right}</div>;

  return (
    <div className="cam fixed inset-0 z-[70] flex flex-col" role="dialog" aria-modal="true" aria-label={title}>
      <div className="cam-bar">
        <button type="button" onClick={onClose} aria-label="Close camera" className="cam-ic"><Icon.close width="24" height="24" /></button>
        <h2 className="flex-1 min-w-0 truncate text-[17px]" style={{ fontWeight: 600 }}>{title}</h2>
        {hasTorch && !hold && !blur && <button type="button" onClick={toggleTorch} aria-label={torch ? 'Turn flash off' : 'Turn flash on'} aria-pressed={torch} className="cam-ic" style={torch ? { color: 'var(--on-header-accent)' } : undefined}><Icon.bolt width="24" height="24" /></button>}
      </div>
      <div ref={viewRef} className="cam-view">
        <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
        {still && <img src={still} alt="" className="absolute inset-0 w-full h-full object-cover" />}
        {err && !still && (steps ? <ol className="cam-steps">{steps.map((t, i) => <li key={i}><span className="num" aria-hidden="true">{i + 1}</span><span>{t}</span></li>)}</ol>
          : <Icon.cam width="96" height="96" style={{ color: '#8d86a0' }} />)}
        {!err && ready && !blur && !ask && !(reading && still) && <CamFrame shape={frame} box={at} />}
        {zoom && canZoom && ready && !hold && !blur && <button type="button" onClick={toggleZoom} aria-label="Zoom in 2 times" aria-pressed={zoomed} className="cam-zoom">2x</button>}
        {reading && <div className="cam-pips" aria-hidden="true">{[0, 1, 2, 3, 4, 5, 6, 7].map(k => <i key={k} style={{ animationDelay: (k * 0.14) + 's' }} />)}</div>}
      </div>
      <div className="cam-deck"><div className="cam-deck-in">
        <div className="cam-say"><CamBuddy buddy={buddy} /><p role="status">{says}</p></div>
        <div className="cam-ctl">{controls}</div>
        {/* Always there, so the picture never changes size under someone's thumb. */}
        <div className="cam-foot"><div className="cam-cost">{hold ? null : blur ? (aiLeft != null ? 'No AI log used yet.' : null) : cost}</div>
          {tip && <div style={{ visibility: hold || blur || err ? 'hidden' : undefined }}>Tip: hold the camera button to say what you ate.</div>}</div>
      </div></div>
    </div>
  );
}

/* ---- the cameras ---- */
function SmartCamera({ buddy, onBarcode, onPhoto, onSearch, onClose, reading, onCancelRead, note, ask, ignore, aiLeft = aiLeftNow(), tip }) {
  return <CameraScreen buddy={buddy} title="Camera" line="Show me your food, a label or a barcode." steady={2} onBarcode={onBarcode} onPhotos={fs => onPhoto(fs[0])}
    onSearch={onSearch} onClose={onClose} reading={reading} onCancelRead={onCancelRead} aiLeft={aiLeft} tip={tip} note={note} ask={ask} ignore={ignore} zoom fileName="snap.jpg" />;
}
function LiveScanner({ buddy, onFound, onClose, onLabel, onSearch, reading, onCancelRead, note, ask, ignore }) {
  return <CameraScreen buddy={buddy} title="Scan a barcode" line="Fill the frame with the barcode." frame="wide" onBarcode={onFound} onSearch={onSearch}
    alt={onLabel && { icon: 'menu', label: 'Scan label', onClick: onLabel }} onClose={onClose} reading={reading} onCancelRead={onCancelRead} note={note} ask={ask} ignore={ignore} zoom />;
}
function LabelScanner({ buddy, onCapture, onClose, onSearch, note, reading, onCancelRead, aiLeft = aiLeftNow() }) {
  return <CameraScreen buddy={buddy} title="Scan a label" line={'Fit the whole table in. I\u2019ll read the exact numbers.'} frame="tall" onPhotos={fs => onCapture(fs[0])}
    onClose={onClose} reading={reading} onCancelRead={onCancelRead} aiLeft={aiLeft} onSearch={onSearch} note={note} zoom fileName="label.jpg" />;
}
function MealCamera({ buddy, onFiles, onClose, title = 'Your meal', line = 'Fit the whole plate in.', foot, aiLeft = aiLeftNow(), fileName = 'meal.jpg' }) {
  return <CameraScreen buddy={buddy} title={title} line={line} onPhotos={onFiles} multiple onClose={onClose} foot={foot} aiLeft={foot ? null : aiLeft} fileName={fileName} />;
}
