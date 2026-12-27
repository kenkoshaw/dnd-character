// Keyboard shortcuts on the board. Never while typing, while a dialog is open,
// with a modifier held, or in the middle of a drag.
import { ctx } from '../campaign.js';
import { esc } from './esc.js';

const PAN_STEP = 80; // screen px per arrow key press
const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

// Is this key press meant for a form field? (A slider takes no letters;
// the open colour picker takes every key.)
export const isTyping = e => Boolean(e.target.closest?.('input:not([type=range]), textarea, select, [contenteditable="true"], .skill-picking'));

// keys: [{ key, label, run }], key as the person sees it ('F', '?')
export function bindHotkeys(rail, viewport, keys) {
  const byKey = new Map(keys.map(k => [k.key.toLowerCase(), k.run]));
  let pressed = false; // a pointer is down on the map
  const onDown = () => { pressed = true; };
  const onUp = () => { pressed = false; };
  const usable = e => rail === ctx.rail && ctx.role && !e.ctrlKey && !e.metaKey && !e.altKey
    && !isTyping(e)
    && !document.querySelector('.modal-backdrop');

  const onKeyDown = e => {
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
    if (e.key === 'Escape') { if (!viewport.classList.contains('aiming')) rail.escape(); return; }
    if (rail.hasExclusive() || ctx.fogSession) return; // map setup is on, or fog is being painted
    const run = byKey.get(e.key.toLowerCase());
    if (!run) return;
    e.preventDefault();
    run();
  };
  const onKeyUp = e => { if (e.key === ' ') ctx.world?.holdToPan(false); };
  const onBlur = () => { pressed = false; ctx.world?.holdToPan(false); };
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
