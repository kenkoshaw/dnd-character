// The handout on screen: full screen for players, and a strip on the right for
// everyone while one is up (the DM puts it away there, a player opens it again).
import * as store from '../store.js';
import { ctx, toast } from '../campaign.js';
import { esc } from './esc.js';
import { kindOf, isUp, TITLE_CARD_MS } from '../handouts.js';
import { readHandout, readImage, putAway } from '../handoutOps.js';

export function createHandoutView(rail) {
  const closedKey = `vtt_handout_${ctx.cid}`; // the last one this tab closed: a reload leaves it closed
  const bar = document.createElement('div');
  bar.id = 'handoutBar';
  bar.hidden = true;
  document.querySelector('#side').prepend(bar);

  let up = null;       // {id, at, handout, image}: what the DM is showing
  let sheet = null;    // {el, close}: what is open on this screen
  let latest = 0;      // a slow picture must not replace a newer handout
  let titleTimer = null;
  let onChange = () => {};

  const unsub = store.sub(`campaigns/${ctx.cid}/shownHandout`, async shown => {
    const turn = ++latest;
    const next = shown?.id ? await load(shown).catch(e => { toast(e.message); return null; }) : null;
    if (turn !== latest) return;
    clearTimeout(titleTimer);
    sheet?.close();
    up = next;
    const isTitle = up?.handout.kind === 'title';
    if (isTitle) titleTimer = setTimeout(() => { up = null; draw(); }, TITLE_CARD_MS);
    draw();
    if (up && (isTitle || (!rail.isDm && sessionStorage.getItem(closedKey) !== String(up.at)))) openUp();
  });
  ctx.unsubs.push(unsub);

  async function load(shown) {
    const handout = await readHandout(shown.id);
    if (!isUp(shown, handout, store.serverNow())) return null;
    return { ...shown, handout, image: handout.thumb ? await readImage(shown.id) : null };
  }

  function draw() {
    bar.hidden = !up || up.handout.kind === 'title';
    bar.innerHTML = bar.hidden ? '' : `<span>${kindOf(up.handout.kind).icon} <b>${esc(up.handout.title)}</b>${rail.isDm ? '<small>On every player’s screen</small>' : ''}</span>
      <button data-a="look">Look</button>${rail.isDm ? '<button class="primary" data-a="away">Put away</button>' : ''}`;
    onChange();
  }
  bar.onclick = e => {
    const action = e.target.closest('button')?.dataset.a;
    if (action === 'look') openUp();
    if (action === 'away') putAway().catch(err => toast(err.message));
  };

  function openUp() {
    const { at } = up;
    open(up.handout, up.image, () => sessionStorage.setItem(closedKey, String(at)));
  }

  // onClosed: runs when the person closes it, not when the DM puts it away
  function open(h, image, onClosed) {
    sheet?.close();
    const before = document.activeElement;
    const kind = kindOf(h.kind).id;
    const el = document.createElement('div');
    el.className = `modal-backdrop handout ${kind}`; // modal-backdrop: no hotkeys behind it
    el.style.setProperty('--title-card', `${TITLE_CARD_MS}ms`);
    const img = image ? `<img src="${esc(image)}" alt="">` : '';
    const title = `<h2>${esc(h.title)}</h2>`;
    const text = h.text ? `<p>${esc(h.text)}</p>` : '';
    el.innerHTML = `<div class="handout-sheet" role="dialog" aria-modal="true" tabindex="-1">${kind === 'letter' ? title + img + text : img + title + text}</div>
      <button class="handout-close">✕ Close</button>`;
    el.querySelector('.handout-sheet').setAttribute('aria-label', h.title);
    const timer = kind === 'title' ? setTimeout(() => close(), TITLE_CARD_MS) : null;
    const onKey = e => {
      if (e.key !== 'Escape' || document.querySelector('.modal-backdrop:not(.handout)')) return;
      e.stopPropagation(); // an attack being aimed stays
      dismiss();
    };
    const close = () => {
      if (sheet?.el !== el) return;
      sheet = null;
      clearTimeout(timer);
      removeEventListener('keydown', onKey, true);
      el.remove();
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
    const dismiss = () => { close(); onClosed?.(); };
    el.querySelector('.handout-close').onclick = dismiss;
    addEventListener('keydown', onKey, true);
    sheet = { el, close };
    // Below any question that is open (the damage box): typing goes on there.
    const asked = document.querySelector('.modal-backdrop');
    document.body.appendChild(el);
    if (!asked) el.querySelector('.handout-sheet').focus({ preventScroll: true });
  }

  return {
    preview: (handout, image) => open(handout, image),
    shownId: () => up?.id ?? null,
    onChange: fn => { onChange = fn; },
    dispose: () => {
      latest++;
      unsub();
      clearTimeout(titleTimer);
      sheet?.close();
      bar.remove();
    },
  };
}
