'use strict';
/* Driving the session screen (design 50) the way a thumb does. One lift is open at a time, the sets
 * are drawn as a stack to tap between, and tapping the reps you got is what logs the set. */

const btns = (ui) => Array.from(ui.host.querySelectorAll('button'));
const aria = (el) => el.getAttribute('aria-label') || '';

// The screen's own state, off its labels.
const lifts = (ui) => Array.from(ui.host.querySelectorAll('.tl-stack button'));
const liftName = (ui) => ui.host.querySelector('.tl-name').textContent.trim();
const slots = (ui) => Array.from(ui.host.querySelectorAll('.tl-slots button'));
const pad = (ui) => Array.from(ui.host.querySelectorAll('.tl-pad button'));
const weight = (ui) => ui.host.querySelector('.tl-weight input');
const inSession = (ui) => !!ui.host.querySelector('.tl-stack');

// Go to a lift by name, from the picture of the session.
function goLift(ui, name) {
  const el = lifts(ui).find(b => aria(b).indexOf(name + ',') === 0);
  if (!el) throw new Error('no lift called ' + name + ' in: ' + lifts(ui).map(aria).join(' | '));
  return ui.clickEl(el);
}
// Tap the reps you got.
function log(ui, reps) {
  const free = btns(ui).find(b => b.textContent.trim() === 'No weight used');
  if (free) ui.clickEl(free);
  const el = pad(ui).find(b => b.textContent.trim() === String(reps));
  if (!el || el.disabled) throw new Error('cannot log ' + reps + ' on: ' + pad(ui).map(b => b.textContent + (b.disabled ? 'x' : '')).join(' '));
  return ui.clickEl(el);
}
// Type a weight: focus, type, leave the box.
function setWeight(ui, v) {
  const A = ui.doc.defaultView;
  const el = weight(ui);
  const fire = (type) => require('react').act(() => { el.dispatchEvent(new A.FocusEvent(type, { bubbles: true })); });
  fire('focusin'); ui.type(el, v); fire('focusout');
  return ui;
}
const press = (ui, start) => {
  const el = btns(ui).find(b => aria(b).indexOf(start) === 0);
  if (!el) throw new Error('nothing labelled ' + start);
  return ui.clickEl(el);
};
// The one menu, and its second page.
const menu = (ui) => press(ui, 'Options for this lift');
const menuMore = (ui) => menu(ui).click('More for this lift');
// Out to Train, with the session left running.
const stepOut = (ui) => press(ui, 'Back');

module.exports = { btns, aria, lifts, liftName, slots, pad, weight, inSession, goLift, log, setWeight, press, menu, menuMore, stepOut };
