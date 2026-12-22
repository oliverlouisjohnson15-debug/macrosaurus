/*
 * build.mjs - Rebuilds the deployable root index.html from sources in app/.
 * The root index.html is a self-contained bundle: Tailwind CSS + custom styles +
 * inlined vendors (React, ReactDOM) + engine/store/quantity + Babel-transpiled app.jsx.
 * This script splices freshly built blocks into the existing bundle by signature,
 * leaving the vendor blocks and document skeleton untouched.
 *
 * Usage: node build.mjs   (expects npm i @babel/core @babel/preset-react tailwindcss@3 esbuild)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { createHash } from 'crypto';
import { execSync } from 'child_process';
import { transformSync } from '@babel/core';
import { transformSync as esbuildTransform } from 'esbuild';

const read = (p) => readFileSync(p, 'utf8');

// ---- 1. minify what goes into the bundle ----
// Everything below this line is about Fast Data Transfer. The vendor blocks (React, ReactDOM) are
// already production-minified and the Tailwind block is emitted --minify, but the hand-written
// modules were being inlined VERBATIM: engine.js alone went out as 131KB of source because every
// comment we wrote for ourselves was shipped to every user, and the transpiled app block kept
// Babel's indentation. That is ~205KB of the ~750KB a new build costs each user, for bytes no
// browser reads.
//
// IDENTIFIERS ARE DELIBERATELY NOT MANGLED. These are separate classic <script> blocks in one
// global scope: store.js publishes window.Store, the app block reads Engine and Training by name,
// and the render tests concatenate the same sources. Renaming a top-level binding in one block
// would silently break the others, and the saving over whitespace alone is ~5% of transfer. Not
// worth it. Whitespace and syntax only.
function minJs(src) {
  return esbuildTransform(src, {
    loader: 'js',
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    legalComments: 'none',
  }).code.trim();
}

// Each module is spliced back in by a SIGNATURE that is its own leading banner comment (see
// spliceBlock calls below), and a minifier strips comments - so the banner is re-emitted by hand.
// Without it the next build could not find the block it had just written.
function banner(name) {
  return '/*\n * ' + name + ' */\n';
}

// The custom-styles block is located by a signature that begins with its Google Fonts @import, and
// a CSS minifier is free to renormalise url() quoting. So the leading @import lines are carried
// through byte-for-byte and only what follows them is minified.
function minCss(src) {
  const lines = src.split('\n');
  let i = 0;
  const head = [];
  while (i < lines.length && (/^\s*@import\b/.test(lines[i]) || !lines[i].trim())) {
    if (lines[i].trim()) head.push(lines[i].trim());
    i++;
  }
  const body = esbuildTransform(lines.slice(i).join('\n'), { loader: 'css', minify: true }).code.trim();
  return (head.length ? head.join('\n') + '\n' : '') + body;
}

// ---- 2. compile tailwind ----
mkdirSync('.build', { recursive: true });
writeFileSync('.build/tw-in.css', '@tailwind base;\n@tailwind utilities;\n');
writeFileSync('.build/tw.config.cjs',
  'module.exports = { content: ["./app/src/*.jsx"], corePlugins: { preflight: true } };\n');
execSync('npx tailwindcss -c .build/tw.config.cjs -i .build/tw-in.css -o .build/tw.css --minify', { stdio: 'pipe' });
const twCss = read('.build/tw.css').trim();

// ---- 3. transpile the app sources ----
// app.jsx has no imports: everything lives in one shared scope, so the sources are simply
// concatenated in order before Babel sees them. That means a file can be split off without
// rewriting anything, as long as it is listed BEFORE the code that uses it (function declarations
// hoist, but `const` does not). Keep this list in dependency order.
// train.jsx sits AFTER app.jsx: everything it exposes is a function declaration, which hoists across
// the whole concatenated script, so app.jsx can render <TrainTab/> while train.jsx is free to use
// app.jsx's `const` helpers (Icon, Card, Pill, Field) at call time.
// sprite-manifest.js is GENERATED (tools/gen-anim.mjs) and must come first: it is a `const`, which
// does not hoist, and app.jsx reads it at module scope.
// The list lives in app/src/manifest.json, because the render tests concatenate the same sources in
// the same order and two copies of a list like that drift the first time a file is added.
const APP_SOURCES = JSON.parse(read('app/src/manifest.json').replace(/^\s*"_":[\s\S]*?",\n/m, '')).sources;
const appSrc = APP_SOURCES.map(f => '/* ---- ' + f + ' ---- */\n' + read(f)).join('\n');
// comments: false. The source comments in app/src are for us, not for the browser, and they are
// not free: they are ~40% of the compressed weight of the app block, which is the single biggest
// thing every user downloads on a new build. Read the comments in app/src; ship the code.
const transpiled = transformSync(appSrc, {
  presets: [['@babel/preset-react', { runtime: 'classic' }]],
  compact: false,
  comments: false,
}).code;

// Babel is run with compact:false so its output stays readable if it ever has to be inspected;
// esbuild is what actually squeezes it. The app block is the single biggest thing a user downloads.
const transpiledMin = minJs(transpiled);

// guard: transpiled output must parse as plain JS, before and after minification
new Function(transpiled);    // throws on syntax error
new Function(transpiledMin); // throws if minification produced something unparseable

const stylesCss = minCss(read('app/src/styles.css').trim());
const engineJs = banner('engine.js') + minJs(read('app/engine.js'));
const storeJs = banner('store.js') + minJs(read('app/store.js'));
const gameJs = banner('game.js') + minJs(read('app/game.js'));
const quantityJs = banner('quantity.js') + minJs(read('app/quantity.js'));
const recipeJs = banner('recipe.js') + minJs(read('app/recipe.js'));
const cofidJs = banner('cofid.js') + minJs(read('app/cofid.js'));
const trainingJs = banner('training.js') + minJs(read('app/training.js'));
const talkJs = banner('talk.js') + minJs(read('app/talk.js'));
const menuJs = banner('menu.js') + minJs(read('app/menu.js'));
const insightJs = banner('insight.js') + minJs(read('app/insight.js'));

let html = read('index.html');

function spliceBlock(startSig, replacement, endTag) {
  const start = html.indexOf(startSig);
  if (start === -1) throw new Error('signature not found: ' + startSig.slice(0, 60));
  const end = html.indexOf(endTag, start + startSig.length);
  if (end === -1) throw new Error('end tag not found after: ' + startSig.slice(0, 60));
  html = html.slice(0, start) + replacement + html.slice(end + endTag.length);
}

// tailwind block: always the first <style> in the document (older tailwind emitted a
// /*! tailwindcss */ banner, newer minified builds do not, so match on the tag itself)
spliceBlock('<style>', '<style>' + twCss + '</style>', '</style>');
// custom styles block (starts with the Press Start 2P @import)
spliceBlock("<style>@import url('https://fonts.googleapis.com", '<style>' + stylesCss + '\n</style>', '</style>');
// engine block
spliceBlock('<script>/*\n * engine.js', '<script>' + engineJs + '\n</script>', '</script>');
// store block
spliceBlock('<script>\n/*\n * store.js', '<script>\n' + storeJs + '\n</script>', '</script>');
// game block (pure gamification logic) - splice if present, else first-time insert before quantity
const gameBlock = '<script>\n' + gameJs + '\n</script>';
if (html.includes('<script>\n/*\n * game.js')) {
  spliceBlock('<script>\n/*\n * game.js', gameBlock, '</script>');
} else {
  const qStart = html.indexOf('<script>\n/*\n * quantity.js');
  if (qStart === -1) throw new Error('quantity block not found for game.js insertion');
  html = html.slice(0, qStart) + gameBlock + '\n' + html.slice(qStart);
}
// quantity block
spliceBlock('<script>\n/*\n * quantity.js', '<script>\n' + quantityJs + '\n</script>', '</script>');
// recipe block (pure recipe helpers) - splice if present, else first-time insert after quantity
const recipeBlock = '<script>\n' + recipeJs + '\n</script>';
if (html.includes('<script>\n/*\n * recipe.js')) {
  spliceBlock('<script>\n/*\n * recipe.js', recipeBlock, '</script>');
} else {
  const qEnd = html.indexOf('</script>', html.indexOf('<script>\n/*\n * quantity.js')) + '</script>'.length;
  if (qEnd < '</script>'.length) throw new Error('quantity block end not found for recipe.js insertion');
  html = html.slice(0, qEnd) + '\n' + recipeBlock + html.slice(qEnd);
}
// cofid block (grounding an AI estimate against the UK food tables) - splice if present, else
// first-time insert after recipe
const cofidBlock = '<script>\n' + cofidJs + '\n</script>';
if (html.includes('<script>\n/*\n * cofid.js')) {
  spliceBlock('<script>\n/*\n * cofid.js', cofidBlock, '</script>');
} else {
  const rEnd = html.indexOf('</script>', html.indexOf('<script>\n/*\n * recipe.js')) + '</script>'.length;
  if (rEnd < '</script>'.length) throw new Error('recipe block end not found for cofid.js insertion');
  html = html.slice(0, rEnd) + '\n' + cofidBlock + html.slice(rEnd);
}
// training block (pure resistance-training engine) - splice if present, else first-time insert
// after recipe. Nothing else depends on it at load time, so its position only has to be before the
// app script that calls it.
const trainingBlock = '<script>\n' + trainingJs + '\n</script>';
if (html.includes('<script>\n/*\n * training.js')) {
  spliceBlock('<script>\n/*\n * training.js', trainingBlock, '</script>');
} else {
  const rEnd = html.indexOf('</script>', html.indexOf('<script>\n/*\n * recipe.js')) + '</script>'.length;
  if (rEnd < '</script>'.length) throw new Error('recipe block end not found for training.js insertion');
  html = html.slice(0, rEnd) + '\n' + trainingBlock + html.slice(rEnd);
}
// talk block (what the buddy's conversation is allowed to do) - splice if present, else first-time
// insert after training. Load order only has to put it before the app script that reads Talk.TOOLS.
const talkBlock = '<script>\n' + talkJs + '\n</script>';
if (html.includes('<script>\n/*\n * talk.js')) {
  spliceBlock('<script>\n/*\n * talk.js', talkBlock, '</script>');
} else {
  const tEnd = html.indexOf('</script>', html.indexOf('<script>\n/*\n * training.js')) + '</script>'.length;
  if (tEnd < '</script>'.length) throw new Error('training block end not found for talk.js insertion');
  html = html.slice(0, tEnd) + '\n' + talkBlock + html.slice(tEnd);
}

// menu block (choosing what to order from a menu) - splice if present, else first-time insert after
// talk. Load order only has to put it before the app script that calls MenuIdeas.
const menuBlock = '<script>\n' + menuJs + '\n</script>';
if (html.includes('<script>\n/*\n * menu.js')) {
  spliceBlock('<script>\n/*\n * menu.js', menuBlock, '</script>');
} else {
  const kEnd = html.indexOf('</script>', html.indexOf('<script>\n/*\n * talk.js')) + '</script>'.length;
  if (kEnd < '</script>'.length) throw new Error('talk block end not found for menu.js insertion');
  html = html.slice(0, kEnd) + '\n' + menuBlock + html.slice(kEnd);
}

// insight block (what the buddy has noticed across the fortnight) - splice if present, else
// first-time insert after menu. Load order only has to put it before the app script that reads Insight.
const insightBlock = '<script>\n' + insightJs + '\n</script>';
if (html.includes('<script>\n/*\n * insight.js')) {
  spliceBlock('<script>\n/*\n * insight.js', insightBlock, '</script>');
} else {
  const mEnd = html.indexOf('</script>', html.indexOf('<script>\n/*\n * menu.js')) + '</script>'.length;
  if (mEnd < '</script>'.length) throw new Error('menu block end not found for insight.js insertion');
  html = html.slice(0, mEnd) + '\n' + insightBlock + html.slice(mEnd);
}

// app block (transpiled): the script holding the React app. Babel's output start can vary between
// versions (some hoist an `_extends` helper before `const { ... } = React`), so we don't match on the
// first line. Instead we locate the block by the render call it always contains and splice the whole
// enclosing <script>...</script>.
{
  const marker = 'ReactDOM.createRoot';
  const mi = html.indexOf(marker);
  if (mi === -1) throw new Error('app render marker not found: ' + marker);
  const start = html.lastIndexOf('<script>', mi);
  const end = html.indexOf('</script>', mi);
  if (start === -1 || end === -1) throw new Error('app script bounds not found');
  html = html.slice(0, start) + '<script>' + transpiledMin + '\n</script>' + html.slice(end + '</script>'.length);
}

// sanity checks
if (html.includes('—')) throw new Error('em dash found in bundle');
if (!html.includes('ReactDOM.createRoot')) throw new Error('app render call missing');

// ---- the build's identity ----
// A hash of the page with its own stamp blanked, written into the page and into sw.js. The page carries
// it so the app knows which build it IS, rather than asking the worker and being told about a newer one.
const STAMP = /<meta name="build" content="[^"]*" \/>/;
if (!STAMP.test(html)) html = html.replace('<title>', '<meta name="build" content="" />\n<title>');
html = html.replace(STAMP, '<meta name="build" content="" />');
const buildId = createHash('sha256').update(html).digest('hex').slice(0, 12);
html = html.replace(STAMP, '<meta name="build" content="' + buildId + '" />');

writeFileSync('index.html', html);
console.log('built index.html:', html.length, 'bytes');

// ---- 5. stamp the service worker with this build's identity ----
// sw.js serves the shell cache-first, so the ONLY thing that tells a browser a new build exists is
// sw.js changing. Deriving VERSION from the shell's content hash makes that automatic: every build
// that changes index.html changes VERSION, gets a fresh cache, and raises the app's reload banner,
// and a build that changes nothing writes nothing. Bumping it by hand was a step you could forget.
const sw = read('sw.js');
const swNext = sw.replace(/const VERSION = '[^']*';/, "const VERSION = '" + buildId + "';");
if (swNext === sw && !sw.includes("const VERSION = '" + buildId + "';")) {
  throw new Error('sw.js VERSION line not found - the shell cache would not be invalidated');
}
if (swNext !== sw) {
  writeFileSync('sw.js', swNext);
  console.log('stamped sw.js VERSION:', buildId);
} else {
  console.log('sw.js VERSION unchanged:', buildId);
}
