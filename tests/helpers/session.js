'use strict';
/* Driving the session screen (design 51, the logbook) the way a thumb does. One lift to a page, its
 * sets as lines, the reps stepped on the line, and one gold button that writes the set in. */

const btns = (ui) => Array.from(ui.host.querySelectorAll('button'));
const aria = (el) => el.getAttribute('aria-label') || '';

// The screen's own state, off its labels.
const lifts = (ui) => Array.from(ui.host.querySelectorAll('.lb-tabs button'));
const liftName = (ui) => ui.host.querySelector('.tl-name').textContent.trim();
const slots = (ui) => Array.from(ui.host.querySelectorAll('.lb-line'));
const inSession = (ui) => !!ui.host.querySelector('.lb-foot');
const says = (ui) => { const el = ui.host.querySelector('.lb-stage'); return el ? el.textContent : ''; };
const gold = (ui) => ui.host.querySelector('.lb-foot .ms-a');
// The number on the line you are on: the weight, and the reps.
const weight = (ui) => { const el = ui.host.querySelector('.lb-kg'); return el ? el.textContent : null; };
const reps = (ui) => { const el = ui.host.querySelector('.lb-reps'); return el ? +el.textContent : null; };

const press = (ui, start) => {
  const el = btns(ui).find(b => aria(b).indexOf(start) === 0) || btns(ui).find(b => b.textContent.trim().indexOf(start) === 0);
  if (!el) throw new Error('nothing labelled ' + start + ' in: ' + btns(ui).map(b => aria(b) || b.textContent).join(' | '));
  return ui.clickEl(el);
};
// Go to a lift by name, from the numbered tabs.
function goLift(ui, name) {
  const el = lifts(ui).find(b => aria(b).indexOf(name + ',') === 0);
  if (!el) throw new Error('no lift called ' + name + ' in: ' + lifts(ui).map(aria).join(' | '));
  return ui.clickEl(el);
}
/* The button takes one press in 0.7 seconds, so a double tap is one set. A test is faster than a
 * thumb, so the app's clock is moved on before each press. */
let ahead = 0;
function later(ui, ms) {
  const D = ui.doc.defaultView.Date;
  if (!D.__now) { D.__now = D.now; D.now = () => D.__now() + ahead; }
  ahead += ms || 1000;
}
const go = (ui) => { later(ui); return ui.clickEl(gold(ui)); };
const ready = (ui) => {
  if (gold(ui) && /^Warm-up done/.test(gold(ui).textContent)) { later(ui); press(ui, 'Skip warm-ups'); }
};
// Write a set in: past the warm-ups, step to the reps, press the button.
function log(ui, n) {
  if (ui.has('Any more reps in you?')) press(ui, 'Skip');
  ready(ui);
  if (/^Set the weight/.test(gold(ui).textContent)) press(ui, 'No weight used');
  if (reps(ui) == null) throw new Error('no set to write in: ' + gold(ui).textContent);
  for (let i = 0; i < 80 && reps(ui) !== +n; i++) press(ui, reps(ui) < +n ? 'One rep more' : 'One rep fewer');
  return go(ui);
}
// Type into a box that saves when you leave it.
function keep(ui, sel, v) {
  const el = ui.host.querySelector(sel), A = ui.doc.defaultView;
  const fire = (type) => require('react').act(() => { el.dispatchEvent(new A.FocusEvent(type, { bubbles: true })); });
  fire('focusin'); ui.type(el, String(v)); fire('focusout');
  return ui;
}
function openWeight(ui) {
  ready(ui);
  return /^Set the weight/.test(gold(ui).textContent) ? go(ui) : press(ui, 'Weight,');
}
// Type a weight: open the sheet, type, close it.
function setWeight(ui, v) {
  openWeight(ui); keep(ui, '.lb-weigh input', v);
  return press(ui, 'Close');
}
// The sheets.
const about = (ui) => ui.clickEl(ui.host.querySelector('.lb-h button'));
const menuMore = (ui) => about(ui).click('More for this lift');
const cant = (ui) => press(ui, 'Can’t do this one?');
const all = (ui) => press(ui, 'All lifts in this session');
// Out to Train, with the session left running.
const stepOut = (ui) => press(ui, 'Back');

module.exports = { btns, aria, lifts, liftName, slots, weight, reps, gold, says, inSession, goLift, log, go, ready, later, setWeight, openWeight, keep, press, about, menuMore, cant, all, stepOut };
