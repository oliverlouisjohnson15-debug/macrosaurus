// Design 49 (cohesion): gold once per screen, and exact numbers in steps rather than sliders.
const test = require('node:test');
const assert = require('node:assert');
const { app, render } = require('./helpers/app');
const A = app();

test('stepNum takes whole steps, clamps, and does not drift', () => {
  assert.strictEqual(A.stepNum(0.1, 1, 0.05, 0.1, 1.2), 0.15);
  assert.strictEqual(A.stepNum(1.2, 1, 0.05, 0.1, 1.2), 1.2);
  assert.strictEqual(A.stepNum(0.1, -1, 0.05, 0.1, 1.2), 0.1);
  assert.strictEqual(A.stepNum(2.4, 1, 0.1, 1.8, 3.1), 2.5);
  assert.strictEqual(A.stepNum(-400, -1, 50, -400, 400), -400);
  assert.strictEqual(A.stepNum(0, 1, 50, -400, 400), 50);
});

test('the gold A button is marked so the tab bar can step down; B and danger are not', () => {
  assert.ok(render(A.Btn, { children: 'Start' }).html.includes('ms-a'));
  assert.ok(render(A.Btn, { kind: 'accent', children: 'Check in' }).html.includes('ms-a'));
  assert.ok(!render(A.Btn, { kind: 'ghost', children: 'Edit' }).html.includes('ms-a'));
  assert.ok(!render(A.Btn, { kind: 'danger', children: 'Delete' }).html.includes('ms-a'));
});

test('a Stepper greys out each end at its limit and names its buttons', () => {
  const h = render(A.Stepper, { label: 'Pace', value: '1.2 kg/wk', incOff: true, decLabel: 'Slower pace', incLabel: 'Faster pace' }).html;
  assert.ok(h.includes('aria-label="Slower pace"') && h.includes('aria-label="Faster pace"'), h);
  assert.ok(/aria-label="Faster pace"[^>]*disabled|disabled[^>]*aria-label="Faster pace"/.test(h), 'the + at the top should be disabled: ' + h);
  assert.ok(h.includes('1.2 kg/wk'));
});

test('no screen source sets an exact number with a range slider', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const dir = path.join(__dirname, '..', 'app', 'src');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsx'))) {
    assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('type="range"'), f + ' still has a slider');
  }
});

test('a Field holding buttons is a group, not a label (a tap on its words must not press −)', () => {
  const h = render(A.Field, { label: 'Pace', group: true, children: 'x' }).html;
  assert.ok(h.startsWith('<div') && h.includes('role="group"'), h);
  assert.ok(render(A.Field, { label: 'Name', children: 'x' }).html.startsWith('<label'));
});
