// The colour picker in the skill window (skillPopup.js): the browser's own has no Done button
// and can't keep colours. Saved colours belong to the account, so they are there
// for every skill, character and NPC of the same person.
import * as store from '../store.js';
import { toast } from '../campaign.js';
import { hexToHsv, hsvToHex, typedColor, savedColors, savedKey, MAX_SAVED } from '../color.js';
import { clamp } from '../fx/kit.js';
import { esc } from './esc.js';

// Fills el. onInput(hex): on every move. onDone(): Done or Enter.
// → { dispose } for when it goes.
export function openColorPicker(el, { color, onInput, onDone }) {
  el.innerHTML = `<div class="picker-top"><div class="picker-view"><img alt=""></div>
      <div class="picker-square" tabindex="0" role="slider" aria-label="Strength and brightness"><i></i></div></div>
    <input class="picker-hue" type="range" min="0" max="359" aria-label="Hue">
    <div class="picker-row"><input class="picker-hex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Colour code"><button type="button" data-p="keep"></button></div>
    <div class="picker-saved" role="group" aria-label="Saved colours"></div>
    <button type="button" class="picker-done" data-p="done">Done</button>`;
  const q = sel => el.querySelector(sel);
  const square = q('.picker-square'), hue = q('.picker-hue'), code = q('.picker-hex'), keep = q('[data-p=keep]'), list = q('.picker-saved');
  let hsv = hexToHsv(color), saved = [];
  const hex = () => hsvToHex(hsv);

  function draw() {
    const now = hex();
    square.style.setProperty('--hue', `hsl(${hsv.h} 100% 50%)`);
    square.setAttribute('aria-valuetext', `${Math.round(hsv.s * 100)}% strong, ${Math.round(hsv.v * 100)}% bright`);
    const dot = square.firstElementChild;
    dot.style.left = `${hsv.s * 100}%`;
    dot.style.top = `${(1 - hsv.v) * 100}%`;
    dot.style.background = now;
    hue.value = hsv.h;
    if (document.activeElement !== code) code.value = now;
    const kept = saved.includes(now);
    keep.textContent = kept ? 'Remove from saved' : 'Save this colour';
    keep.disabled = !kept && saved.length >= MAX_SAVED;
    keep.title = keep.disabled ? `You can save ${MAX_SAVED} colours. Pick one and remove it first.` : '';
    [...list.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.color === now)));
  }
  const pick = next => { hsv = next; draw(); onInput(hex()); };

  // Drag anywhere in the square, also past its edge.
  const drag = e => {
    const r = square.getBoundingClientRect();
    pick({ ...hsv, s: clamp((e.clientX - r.left) / r.width), v: 1 - clamp((e.clientY - r.top) / r.height) });
  };
  square.addEventListener('pointerdown', e => { square.setPointerCapture(e.pointerId); drag(e); });
  square.addEventListener('pointermove', e => { if (square.hasPointerCapture(e.pointerId)) drag(e); });
  square.addEventListener('keydown', e => {
    const [s, v] = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key] || [];
    if (s === undefined) return;
    e.preventDefault();
    pick({ ...hsv, s: clamp(hsv.s + s), v: clamp(hsv.v + v) });
  });
  hue.addEventListener('input', () => pick({ ...hsv, h: Number(hue.value) }));
  code.addEventListener('input', () => { const typed = typedColor(code.value); if (typed) pick(hexToHsv(typed)); });
  code.addEventListener('blur', draw); // half a code: back to the colour there is

  const path = `users/${store.uid()}/colors`;
  keep.addEventListener('click', async () => {
    const now = hex();
    try { await (saved.includes(now) ? store.del(`${path}/${savedKey(now)}`) : store.write(`${path}/${savedKey(now)}`, store.serverNow())); } catch (e) { toast(e.message); }
  });
  list.addEventListener('click', e => { const chosen = e.target.dataset.color; if (chosen) pick(hexToHsv(chosen)); });
  const unsub = store.sub(path, stored => {
    saved = savedColors(stored);
    list.innerHTML = saved.map(c => `<button type="button" data-color="${esc(c)}" aria-label="${esc(c)}" title="${esc(c)}" style="background:${esc(c)}"></button>`).join('')
      || '<span>Saved colours show here, for all your skills.</span>';
    draw();
  });

  q('[data-p=done]').addEventListener('click', onDone);
  el.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); onDone(); } }; // not the form's Save
  draw();
  return { dispose: () => { unsub(); el.onkeydown = null; el.innerHTML = ''; } };
}
