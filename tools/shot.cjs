// Screenshot the built app (index.html) at 390px in ?demo, after a list of taps.
//   node tools/shot.cjs out.png 'Progress|^Weekly shape|^Fri up, Sat big' [dark]
// Each tap is a regex matched against a button's text or aria-label; '|' separates taps, so a tap
// can't contain '|'. SHOT_TYPE='82.4kg' types it into the box and sends it; SHOT_AFTER taps after that. Add `sheet` to shoot an open sheet in the viewport. Prints whether each tap landed, then the page's first text.
// Fixed overlays (toasts, nav) are hidden so a full-page shot reads cleanly.
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const [out, taps, ...flags] = process.argv.slice(2);
  const file = path.resolve(__dirname, '..', 'index.html');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    colorScheme: flags.includes('dark') ? 'dark' : 'light' });
  p.on('pageerror', e => console.log('PAGE ERROR', e.message));
  // SHOT_TIME pins the page clock (an ISO time), for mealtime and night states.
  if (process.env.SHOT_TIME) await p.clock.install({ time: new Date(process.env.SHOT_TIME) });
  // SHOT_URL serves the build over http (e.g. python3 -m http.server), so /sprites/ paths load.
  await p.goto((process.env.SHOT_URL || ('file://' + file)) + '?demo' + (process.env.SHOT_QS || ''), { waitUntil: 'load' });
  await p.waitForTimeout(2500);
  const click = (rx) => p.evaluate(s => {
    const r = new RegExp(s);
    const el = [...document.querySelectorAll('button,[role=button],[role=radio],[role=switch]')]
      .find(x => r.test(x.textContent.trim()) || r.test(x.getAttribute('aria-label') || ''));
    if (el) { el.click(); return true; } return false;
  }, rx);
  for (let i = 0; i < 6; i++) { await click('^(Maybe later|Nice one|Not now|Skip)$'); await p.waitForTimeout(300); }
  for (const s of (taps || '').split('|').filter(Boolean)) { console.log(s, await click(s)); await p.waitForTimeout(600); }
  // SHOT_TYPE types into the box on screen and sends it (design 48: you talk in the box).
  if (process.env.SHOT_TYPE) { await p.fill('.ms-boxtype', process.env.SHOT_TYPE); await p.press('.ms-boxtype', 'Enter'); await p.waitForTimeout(900);
    for (const s of (process.env.SHOT_AFTER || '').split('|').filter(Boolean)) { console.log(s, await click(s)); await p.waitForTimeout(600); } }
  // `sheet` keeps fixed layers (a sheet or modal is one) and shoots the viewport instead.
  const sheet = flags.includes('sheet');
  if (!sheet) await p.addStyleTag({ content: '.fixed, nav { display: none !important }' });
  await p.waitForTimeout(300);
  await p.screenshot({ path: out, fullPage: !sheet });
  console.log((await p.evaluate(() => document.body.innerText)).slice(0, 400));
  await b.close();
})();
