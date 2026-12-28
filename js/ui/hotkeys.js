// Keyboard shortcuts on the board. Never while typing, while a dialog is open,
// with a modifier held, or in the middle of a drag.
// An action's key (js/actionKeys.js) fires it, once however long it is held.
import { ctx } from '../campaign.js';
import { esc } from './esc.js';

const PAN_STEP = 80; // screen px per arrow key press
const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

// Is this key press meant for a form field? (A slider takes no letters;
// the open colour picker takes every key.)
export const isTyping = e => Boolean(e.target.closest?.('input:not([type=range]), textarea, select, [contenteditable="true"], .skill-picking'));

// keys: [{ key, label, run }], key as the person sees it ('F', '?')
// fireAction(key): fires the action with that key → false when no action has it.
// It goes before a tool with the same key.
export function bindHotkeys(rail, viewport, keys, fireAction) {
  const byKey = new Map(keys.map(k => [k.key.toLowerCase(), k.run]));
  let pressed = false; // a pointer is down on the map
  let held = null; // the action's key that is down (its code)
  const onDown = () => { pressed = true; };
  const onUp = () => { pressed = false; };
  const usable = e => rail === ctx.rail && ctx.role && !e.ctrlKey && !e.metaKey && !e.altKey
    && !isTyping(e)
    && !document.querySelector('.modal-backdrop');

  const onKeyDown = e => {
    // Still down: not to be typed into the box that asks for the damage.
    if (e.repeat && e.code === held) { e.preventDefault(); return; }
    if (!usable(e)) return;
    const onBoard = e.target === document.body; // not on a focused button
    if (e.key === ' ' && onBoard) { e.preventDefault(); ctx.world.holdToPan(true); return; }
    if (pressed) return;
    if (ARROWS[e.key] && onBoard) {
      e.preventDefault();
      ctx.world.panBy(ARROWS[e.key][0] * PAN_STEP, ARROWS[e.key][1] * PAN_STEP);
      return;
    }
    if (e.repeat) return;
    // An attack being aimed cancels itself on Esc; the rest stays as it is.
    if (e.key === 'Escape' && ctx.fogSession) { ctx.fogSession.cancel(); return; }
    if (e.key === 'Escape' && ctx.calibration) { ctx.calibration.cancel(); return; }
    if (e.key === 'Escape') { if (!viewport.classList.contains('aiming')) rail.escape(); return; }
    if (rail.hasExclusive() || ctx.fogSession) return; // map setup is on, or fog is being painted
    if (fireAction(e.key.toLowerCase())) {
      e.preventDefault();
      held = e.code;
      return;
    }
    const run = byKey.get(e.key.toLowerCase());
    if (!run) return;
    e.preventDefault();
    run();
  };
  const onKeyUp = e => {
    if (e.key === ' ') ctx.world?.holdToPan(false);
    if (e.code === held) held = null;
  };
  const onBlur = () => { pressed = false; held = null; ctx.world?.holdToPan(false); };
  // Capture: this must see "aiming" before the attack tool's own Esc clears it.
  addEventListener('keydown', onKeyDown, true);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', onBlur);
  viewport.addEventListener('pointerdown', onDown, true);
  addEventListener('pointerup', onUp, true);
  addEventListener('pointercancel', onUp, true);
  return () => {
    removeEventListener('keydown', onKeyDown, true);
    removeEventListener('keyup', onKeyUp);
    removeEventListener('blur', onBlur);
    viewport.removeEventListener('pointerdown', onDown, true);
    removeEventListener('pointerup', onUp, true);
    removeEventListener('pointercancel', onUp, true);
  };
}

// The list behind the ? button. more: rows that are not single keys.
export function shortcutsHtml(keys, more) {
  const rows = [...keys.map(k => [k.key, k.label]), ...more];
  return `<h3>Shortcuts</h3><dl class="shortcuts">${rows.map(([key, label]) =>
    `<dt><kbd>${esc(key)}</kbd></dt><dd>${esc(label)}</dd>`).join('')}</dl>`;
}
