# Macrosaurus

Adaptive UK macro and body-composition tracker, as a PWA.

- Source: `app/src/*.jsx` (UI), `app/engine.js` (maths), `app/store.js` (persistence and migrations).
- Build: `node build.mjs` writes the root `index.html` and stamps `sw.js`. Commit both.
- Test: `npm ci` once, then `npm test` (node test runner). Every test must pass.
- Deploy: Vercel deploys `main` automatically. Never merge without the user's go-ahead.
- Design: `DESIGN.md` is the system. Its **Page rules** decide what goes on a page.
- To design or build a page, use the `build-page` skill (`.claude/skills/build-page/SKILL.md`). To audit
  one, use `improve-ui`. Plans go in `design-plans/`.
- Screenshots: `node tools/shot.cjs out.png 'Progress|^Weekly shape'`.
