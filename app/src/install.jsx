/* =====================================================================
   ADD TO HOME SCREEN (design-plans/56-home-screen).
   Everyone on a phone who has not added Macrosaurus is shown how, for the browser they are actually
   in. Three places, one screen:
     InstallGate     full screen, once a day, until it is added
     InstallStrip    the line at the top of Today, always there until it is added
     InstallMenuRow  the row in You
   Android's own install dialog is used wherever the browser offers it. iOS has no such thing, so it
   gets the taps, drawn with the glyphs Safari uses.
   This file is listed BEFORE app.jsx: the listeners below have to be up before React mounts, or a
   `beforeinstallprompt` fired early is lost.
   ===================================================================== */
let DEFERRED_INSTALL = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); DEFERRED_INSTALL = e; try { window.dispatchEvent(new Event('mac:installable')); } catch (_) {} });
  window.addEventListener('appinstalled', function () { DEFERRED_INSTALL = null; try { markInstallAdded(); window.dispatchEvent(new Event('mac:installed')); window.MTRACK && MTRACK('pwa_installed'); } catch (_) {} });
}
/* Running from the home screen right now. The referrer is NOT evidence of it: a link opened from Gmail
   or the Google app arrives in ordinary Chrome with an android-app:// referrer. */
function isStandalonePWA() { try { return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; } catch (_) { return false; } }

/* WHICH TAPS THIS PERSON NEEDS. Pure, so every browser can be tested without owning it.
   os: 'iphone' | 'ipad' | 'android' | null (a computer, which is never asked).
   way: 'safari' | 'safari26' | 'ios-other' | 'prompt' | 'chrome' | 'samsung' | 'firefox' | 'inapp'. */
const IN_APP_RX = /FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview|TikTok|Snapchat|Twitter|LinkedInApp|Pinterest|\bLine\/|MicroMessenger|GSA\//i;
function installWay(env) {
  const ua = (env && env.ua) || '';
  const ipad = /iPad/i.test(ua) || (env.platform === 'MacIntel' && env.touch > 1);   // iPadOS says it is a Mac
  if (ipad || /iPhone|iPod/i.test(ua)) {
    const os = ipad ? 'ipad' : 'iphone';
    if (IN_APP_RX.test(ua) || !/Safari\//i.test(ua)) return { os, way: 'inapp' };
    if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|Brave/i.test(ua)) return { os, way: 'ios-other' };
    // Safari 26 froze the iOS version in the user agent, so it is read off Safari's own.
    const v = +((ua.match(/Version\/(\d+)/) || [])[1] || 0);
    return { os, way: v >= 26 && !ipad ? 'safari26' : 'safari' };
  }
  if (/Android/i.test(ua)) {
    const os = 'android';
    if (env.canPrompt) return { os, way: 'prompt' };
    if (IN_APP_RX.test(ua) || /; wv\)/.test(ua)) return { os, way: 'inapp' };
    if (/SamsungBrowser/i.test(ua)) return { os, way: 'samsung' };
    if (/Firefox/i.test(ua)) return { os, way: 'firefox' };
    return { os, way: 'chrome' };
  }
  return { os: null, way: null };
}
// `?demo&install=safari26` (or `android-chrome`, `ipad-safari`…) previews any of them on a computer.
function installHere(canPrompt) {
  try {
    if (DEMO) {
      const q = new URLSearchParams(window.location.search).get('install');
      if (!q) return { os: null, way: null };
      const m = q.match(/^(android|iphone|ipad)-(.+)$/);
      return m ? { os: m[1], way: m[2] } : { os: /^(prompt|chrome|samsung|firefox)$/.test(q) ? 'android' : 'iphone', way: q };
    }
    return installWay({ ua: navigator.userAgent, platform: navigator.platform, touch: navigator.maxTouchPoints || 0, canPrompt: !!canPrompt });
  } catch (_) { return { os: null, way: null }; }
}

/* WHEN TO ASK. "Not now" holds the full screen until tomorrow. "I've added it" (or Android saying so)
   holds everything for a week: if it is true, opening the icon records it on the account for good. */
const INSTALL_LATER_KEY = 'mac_install_later_day', INSTALL_ADDED_KEY = 'mac_install_added_at';
const INSTALL_ADDED_MS = 7 * 864e5;
function markInstallLater() { try { localStorage.setItem(INSTALL_LATER_KEY, Store.todayISO()); } catch (_) {} }
function markInstallAdded() { try { localStorage.setItem(INSTALL_ADDED_KEY, String(Date.now())); } catch (_) {} }
function installAddedHere() { try { const v = +localStorage.getItem(INSTALL_ADDED_KEY) || 0; return !!v && Date.now() - v < INSTALL_ADDED_MS; } catch (_) { return false; } }
function installAskedToday() { try { return localStorage.getItem(INSTALL_LATER_KEY) === Store.todayISO(); } catch (_) { return false; } }
// The account knows which kinds of device have opened it from the home screen (written by InstallGate).
function installKnown(db, os) { return !!(((db && db.onboarding && db.onboarding.homeApp) || {})[os]); }

function useInstall(db) {
  const [deferred, setDeferred] = useState(DEFERRED_INSTALL);
  const [added, setAdded] = useState(installAddedHere);
  useEffect(() => {
    const onCan = () => setDeferred(DEFERRED_INSTALL);
    const onDone = () => { setDeferred(null); setAdded(true); };
    window.addEventListener('mac:installable', onCan);
    window.addEventListener('mac:installed', onDone);
    onCan();   // in case it fired between module load and mount
    return () => { window.removeEventListener('mac:installable', onCan); window.removeEventListener('mac:installed', onDone); };
  }, []);
  async function prompt() {
    const d = DEFERRED_INSTALL;
    if (!d) return 'unavailable';
    try {
      d.prompt();
      const res = await d.userChoice;
      const outcome = (res && res.outcome) || 'dismissed';
      // A prompt can be shown once. Said no to, the screen falls back to the menu's own steps.
      DEFERRED_INSTALL = null; setDeferred(null);
      window.MTRACK && MTRACK('pwa_install_prompt', { outcome });
      return outcome;
    } catch (_) { return 'error'; }
  }
  const here = installHere(!!deferred);
  const standalone = isStandalonePWA();
  return { os: here.os, way: here.way, standalone, prompt, needed: !!here.os && !standalone && !added && !installKnown(db, here.os) };
}

/* The browser's own buttons, drawn the way the phone draws them. These are the one place the pixel
   family is wrong: the person is matching a shape on their screen. */
function InstallGlyph({ kind, size = 24 }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
  return (<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...p}>
    {kind === 'share' && <g><path d="M12 15V3" /><path d="M8 7l4-4 4 4" /><path d="M8 10H5v11h14V10h-3" /></g>}
    {kind === 'plus' && <g><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></g>}
    {kind === 'dots' && <g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></g>}
    {kind === 'dotsv' && <g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></g>}
    {kind === 'lines' && <path d="M4 6h16M4 12h16M4 18h16" />}
    {kind === 'tick' && <path d="M5 12.5l4.5 4.5L19 7.5" />}
    {kind === 'globe' && <g><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></g>}
  </svg>);
}
// [glyph, what to tap, the one thing that trips people up]
function installSteps(os, way) {
  const ADD = ['plus', <span>Scroll down and tap <b>Add to Home Screen</b></span>];
  if (way === 'safari26') return [['dots', <span>Tap <b>•••</b> by the address bar, then <b>Share</b></span>, 'If you can already see Share, tap that.'], ADD, ['tick', <span>Tap <b>Add</b></span>]];
  if (way === 'safari') return [['share', <span>Tap <b>Share</b> at the {os === 'ipad' ? 'top' : 'bottom'} of Safari</span>], ADD, ['tick', <span>Tap <b>Add</b></span>]];
  if (way === 'ios-other') return [['share', <span>Tap <b>Share</b> in the address bar or menu</span>], ADD.concat('Not in the list? Open this page in Safari instead.'), ['tick', <span>Tap <b>Add</b></span>]];
  if (way === 'samsung') return [['lines', <span>Tap the <b>menu</b> at the bottom</span>], ['plus', <span>Tap <b>Add page to</b>, then <b>Home screen</b></span>], ['tick', <span>Tap <b>Add</b></span>]];
  if (way === 'chrome' || way === 'firefox') return [['dotsv', <span>Tap the browser’s <b>menu</b></span>], ['plus', <span>Tap <b>Add to Home screen</b></span>, 'Some phones call it Install app.'], ['tick', <span>Tap <b>Install</b> or <b>Add</b></span>]];
  if (way === 'inapp') return [['dots', <span>Tap the <b>menu</b> in the corner</span>], ['globe', <span>Tap <b>Open in browser</b></span>, 'Or copy the link and paste it into ' + (os === 'android' ? 'Chrome.' : 'Safari.')], ['plus', <span>Log in there, and we’ll show you the last step</span>]];
  return [];
}

// A corner of a home screen with one real icon on it: the thing you are about to have.
function InstallPicture() {
  const blank = (k) => <span key={k} className="shrink-0" style={{ width: 56, height: 56, borderRadius: 13, background: 'var(--hairline)' }} />;
  return (<div className="flex justify-center gap-4 pt-1" aria-hidden="true">
    {blank('a')}
    <span className="flex flex-col items-center gap-1.5" style={{ width: 88 }}>
      <img src="/icon-192.png?v=124" alt="" width="56" height="56" style={{ borderRadius: 13 }} />
      <span className="text-[12px]" style={{ fontWeight: 600 }}>Macrosaurus</span>
    </span>
    {blank('b')}
  </div>);
}

/* THE SCREEN. `added` is what it turns into afterwards, and that half matters as much on an iPhone:
   the home-screen app keeps its own storage, so it opens signed out, and somebody who was not told
   would think their diary had gone. Above the toast (z 120): news about a streak was landing on the title. */
function InstallScreen({ os, way, onPrompt, onAdded, onLater, email, startAdded }) {
  useBackClose(onLater);
  useSheetOpenClass();
  const [added, setAdded] = useState(!!startAdded);
  const [copied, setCopied] = useState(null);
  const ios = os !== 'android';
  const inapp = way === 'inapp';
  function done(how) { markInstallAdded(); setAdded(true); onAdded && onAdded(); try { window.MTRACK && MTRACK('pwa_added_said', { way, how }); } catch (_) {} }
  async function tapPrompt() { const r = await onPrompt(); if (r === 'accepted') done('prompt'); }
  async function copy() { try { await navigator.clipboard.writeText(window.location.origin); setCopied('ok'); } catch (_) { setCopied('no'); } }
  const host = (typeof window !== 'undefined' && window.location.host) || 'app.macrosaurus.com';
  const steps = way === 'prompt' ? [] : installSteps(os, way);
  return (<div id="install-screen" className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="install-title" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
    <div className="min-h-full flex flex-col max-w-sm mx-auto px-5" style={{ paddingTop: 'calc(24px + env(safe-area-inset-top))', paddingBottom: 'calc(16px + env(safe-area-inset-bottom))' }}>
      <h1 id="install-title" className="text-[24px]" style={{ fontWeight: 700, lineHeight: 1.2 }}>{added ? 'Now open it from your home screen' : inapp ? 'Open Macrosaurus in your browser' : 'Add Macrosaurus to your home screen'}</h1>
      <p className="text-[15px] mt-2 mb-5 leading-snug" style={{ color: 'var(--muted)' }}>{added
        ? (ios ? 'Close this tab and tap the Macrosaurus icon.' : 'Close this tab and tap the Macrosaurus icon. It can take a few seconds to appear.')
        : inapp ? 'You’re inside another app, and it can’t add Macrosaurus to your home screen.'
        : ios ? 'It opens like any other app, and it’s the only way reminders can reach your ' + (os === 'ipad' ? 'iPad.' : 'iPhone.')
        : 'It opens full screen from its own icon, like any other app.'}</p>
      <Hero className="p-4">
        {!inapp && <InstallPicture />}
        {added && ios && <p className="text-[15px] leading-snug mt-4 pt-4" style={{ borderTop: '1px solid var(--hairline)' }}>
          The first time, it asks you to log in. Use the same account{email ? <span>, <b style={{ overflowWrap: 'anywhere' }}>{email}</b>,</span> : ''} and everything is there.</p>}
        {!added && steps.length > 0 && <ol className={inapp ? '' : 'mt-4'} style={{ listStyle: 'none', padding: 0, margin: inapp ? 0 : undefined }}>
          {steps.map(([g, body, note], i) => (<li key={i} className="flex items-center gap-3 py-3" style={{ borderTop: i || !inapp ? '1px solid var(--hairline)' : 'none' }}>
            <span className="num text-[22px] shrink-0 text-center" style={{ width: 20 }}>{i + 1}</span>
            <span className="min-w-0 flex-1"><span className="block text-[17px] leading-snug">{body}</span>
              {note && <span className="block text-[13px] mt-0.5 leading-snug" style={{ color: 'var(--muted)' }}>{note}</span>}</span>
            <span className="shrink-0 flex items-center justify-center" style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--sunk)', color: 'var(--link)' }}><InstallGlyph kind={g} /></span>
          </li>))}
        </ol>}
      </Hero>
      <div className="mt-auto pt-2 flex flex-col gap-3">
        {added ? <Btn kind="ghost" className="w-full" onClick={onLater}>Carry on in the browser</Btn> : (<>
          {way === 'prompt' && <Btn className="w-full" onClick={tapPrompt}>Add to home screen</Btn>}
          {inapp && !ios && <Btn className="w-full" onClick={() => { window.location.href = 'intent://' + host + '/#Intent;scheme=https;package=com.android.chrome;end'; }}>Open in Chrome</Btn>}
          {(inapp || way === 'ios-other') && <Btn kind={inapp && ios ? 'primary' : 'ghost'} className="w-full" onClick={copy}>{copied === 'ok' ? 'Link copied' : 'Copy the link'}</Btn>}
          {copied && <p role="status" className="text-[13px] text-center" style={{ color: 'var(--muted)' }}>{copied === 'ok' ? 'Paste it into ' + (ios ? 'Safari.' : 'Chrome.') : 'Couldn’t copy. Type ' + host + ' into ' + (ios ? 'Safari.' : 'Chrome.')}</p>}
          {!inapp && way !== 'prompt' && <Btn kind="ghost" className="w-full" onClick={() => done('said')}>I’ve added it</Btn>}
          <button onClick={onLater} className="w-full text-[15px]" style={{ minHeight: 44, color: 'var(--link)', fontWeight: 600 }}>Not now</button>
        </>)}
      </div>
    </div>
  </div>);
}

/* Once a day, on a phone, until it is added. `hold` is anything already on screen that should have
   its turn first (setup's welcome, a sheet, a live session). */
function InstallGate({ db, update, email, hold }) {
  const inst = useInstall(db);
  const [closed, setClosed] = useState(installAskedToday);
  const [open, setOpen] = useState(false);
  // Opened from the icon: remember it on the account, so a browser on the same kind of phone stops asking.
  useEffect(() => {
    if (DEMO || !inst.standalone || !inst.os || installKnown(db, inst.os)) return;
    update(d => { d.onboarding = d.onboarding || {}; d.onboarding.homeApp = Object.assign({}, d.onboarding.homeApp, { [inst.os]: true }); });
  }, []);
  // Latched: Android reporting the install must turn the screen into its last step, not whip it away.
  useEffect(() => {
    if (open || closed || hold || !inst.needed) return;
    setOpen(true);
    try { window.MTRACK && MTRACK('pwa_gate_view', { os: inst.os, way: inst.way }); } catch (_) {}
  }, [open, closed, hold, inst.needed]);
  if (!open) return null;
  return <InstallScreen os={inst.os} way={inst.way} email={email} onPrompt={inst.prompt}
    onLater={() => { markInstallLater(); setClosed(true); setOpen(false); }} />;
}
// No ✕ on purpose: it is one quiet line, and it leaves when the job is done.
function InstallStrip({ db, email }) {
  const inst = useInstall(db);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState(false);
  return (<>
    {inst.needed && !said && <button onClick={() => setOpen(true)} className="w-full flex items-center gap-3 text-left px-3 mb-4" style={{ minHeight: 64, background: 'var(--sunk)' }}>
      <img src="/icon-192.png?v=124" alt="" width="40" height="40" className="shrink-0" style={{ borderRadius: 9 }} />
      <span className="min-w-0 flex-1"><span className="block text-[15px] leading-snug" style={{ fontWeight: 600 }}>Add to your home screen</span>
        <span className="block text-[13px]" style={{ color: 'var(--muted)' }}>{inst.way === 'prompt' ? 'One tap to add it' : 'Show me how'}</span></span>
      <span className="shrink-0" style={{ color: 'var(--link)' }}><Icon.chevron width="16" /></span>
    </button>}
    {open && <InstallScreen os={inst.os} way={inst.way} email={email} onPrompt={inst.prompt} onAdded={() => setSaid(true)} onLater={() => { markInstallLater(); setOpen(false); }} />}
  </>);
}
// Stays in You for anyone not already running it from the icon, computers included where they can.
function InstallMenuRow({ email }) {
  const inst = useInstall(null);
  const [open, setOpen] = useState(false);
  const desktop = !inst.os && !!DEFERRED_INSTALL && !inst.standalone;
  return (<>
    {(desktop || (inst.os && !inst.standalone)) && <MenuRow icon={<Icon.plus width="24" />} label={desktop ? 'Install on this computer' : 'Add to home screen'} desc="Open Macrosaurus like any other app"
      onClick={() => { if (desktop) inst.prompt(); else setOpen(true); }} />}
    {open && <InstallScreen os={inst.os} way={inst.way} email={email} onPrompt={inst.prompt} onLater={() => setOpen(false)} />}
  </>);
}
