// The tutorial on the board: a pop-up that points at what to click and goes on
// by itself once it is done. Its steps are in js/tour.js. It never holds back
// a click: everything around it works as always.
// How far someone got is kept in this browser, so a reload carries on.
import { ctx, toast } from '../campaign.js';
import { stepsFor, applicable, viewOf, progress, placeBox, cornerSpot } from '../tour.js';

const TICK = 120; // ms between two looks at the screen
const LOST_AFTER = 1200; // ms without anything to point at, before going back a step

const RESUME_AFTER = 1500; // ms after a reload: the campaign has loaded, so what was there before doesn't count as done

const keyOf = kind => `vtt_tour_${kind}`;
const saved = kind => localStorage.getItem(keyOf(kind));

// first: this is where a newcomer begins (map setup, or just joined).
// → { start, did, dispose }
export function createTour(rail, { first }) {
  const kind = rail.isDm ? 'dm' : 'char';
  const steps = stepsFor(kind);
  const did = { attack: 0, ping: 0 };
  let on = null; // { i, since, el, ring, line, shown, missing }
  let timer = 0;

  const visible = sel => [...document.querySelectorAll(sel.replace('{me}', ctx.role?.charId ?? ''))]
    .find(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') || null;
  function look() {
    const me = ctx.characters?.[ctx.role?.charId];
    const here = me?.positions?.[ctx.viewMapId];
    const lib = Object.values(ctx.monsterLib || {});
    return {
      has: sel => Boolean(document.querySelector(sel)),
      setup: rail.isDm && !ctx.meta?.setupDone,
      painting: Boolean(ctx.fogSession), clear: ctx.fogSession?.revealed?.size ?? null,
      kinds: lib.length, attacks: lib.reduce((n, l) => n + Object.keys(l.attacks || {}).length, 0),
      npcs: Object.keys(ctx.monsterData || {}).length,
      at: here ? `${here.x},${here.y}` : null, battle: Boolean(ctx.battle), did: { ...did },
    };
  }

  function start(id = null) {
    stop();
    const el = document.createElement('div');
    el.className = 'tour';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Tutorial');
    const ring = document.createElement('div');
    ring.className = 'tour-ring';
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    line.setAttribute('class', 'tour-line');
    line.innerHTML = '<defs><marker id="tourTip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs><path marker-end="url(#tourTip)"/>';
    document.body.append(line, ring, el);
    on = { el, ring, line };
    timer = setInterval(tick, TICK);
    document.addEventListener('click', afterClick);
    go(Math.max(0, steps.findIndex(x => x.id === id)));
  }

  // A click may put something on the pointer: off the map at once, or the next
  // click could land on the pop-up instead.
  const afterClick = () => setTimeout(tick);

  function stop() {
    clearInterval(timer);
    document.removeEventListener('click', afterClick);
    if (on) [on.el, on.ring, on.line].forEach(x => x.remove());
    on = null;
  }

  function finish(message) {
    stop();
    localStorage.setItem(keyOf(kind), 'done');
    if (message) toast(message);
  }

  // back: the steps to return to, last one first, after a step taken again.
  function go(from, back = []) {
    const s = look();
    const i = applicable(steps, from, s);
    if (i >= steps.length) { finish(); return; }
    Object.assign(on, { i, back, since: s, shown: null, missing: 0 });
    localStorage.setItem(keyOf(kind), steps[i].id);
    tick();
  }

  function tick() {
    if (!on) return;
    if (rail !== ctx.rail) { stop(); return; } // another role's board: it has its own
    on.since.at ??= look().at; // put on the start tile a moment after joining: not a move
    const step = steps[on.i], s = { ...look(), since: on.since };
    if (step.until?.(s)) { if (on.back.length) go(on.back.at(-1), on.back.slice(0, -1)); else go(on.i + 1); return; }
    const view = viewOf(step, s);
    const target = [view.target ?? []].flat().map(visible).find(Boolean) || null;
    if (view.target && !target && step.lost) {
      on.missing ||= Date.now();
      if (Date.now() - on.missing > LOST_AFTER) { go(steps.findIndex(x => x.id === step.lost), [...on.back, on.i]); return; }
    } else on.missing = 0;
    if (on.shown !== view.text) { on.shown = view.text; draw(step, view); }
    place(step, target);
  }

  function draw(step, view) {
    const last = on.i === steps.length - 1;
    const goesOn = !step.until || step.next;
    on.el.innerHTML = `<small>${progress(steps, on.i)}</small><h3>${step.title}</h3><p>${view.text}</p>
      <div class="tour-buttons">
        ${view.example ? `<button class="primary" data-t="example">${view.example.label}</button>` : ''}
        ${last ? '<button class="primary" data-t="finish">Finish</button>'
          : step.must ? '' : `<button ${goesOn ? 'class="primary"' : ''} data-t="next">${step.choice || (goesOn ? 'Next' : 'Skip step')}</button>`}
        ${last ? '' : `<button class="tour-skip" data-t="${step.choice ? 'finish' : 'skip'}">${step.choice ? 'Finish' : 'Skip tutorial'}</button>`}
      </div>`;
    const run = {
      next: () => go((on.back[0] ?? on.i) + 1), // of a step taken again: past the one it was for
      finish: () => finish(),
      skip: () => finish('Tutorial skipped. It is in the ? list whenever you want it.'),
      example: () => useExample(view.example),
    };
    on.el.querySelectorAll('[data-t]').forEach(b => { b.onclick = () => run[b.dataset.t](); });
  }

  // Puts one of our own pictures in a file field, as if it had been chosen.
  async function useExample({ file, into }) {
    try {
      const res = await fetch(file);
      if (!res.ok) throw new Error('Could not load the example.');
      const picked = new DataTransfer();
      picked.items.add(new File([await res.blob()], file.split('/').pop(), { type: 'image/png' }));
      const input = document.querySelector(into);
      if (!input) return;
      input.files = picked.files;
      input.dispatchEvent(new Event('change'));
    } catch (e) { toast(e.message); }
  }

  function place(step, target) {
    const { el, ring, line } = on;
    const box = { w: el.offsetWidth, h: el.offsetHeight }, view = { w: innerWidth, h: innerHeight };
    let r = target?.getBoundingClientRect();
    if (r && (r.right < 0 || r.bottom < 0 || r.left > view.w || r.top > view.h)) r = null; // off the screen
    const map = target?.id === 'mapImg'; // the whole map: nothing to ring
    const panel = target?.closest('.popover, .modal, .skill-pop, #toolopts');
    // A button in a panel that scrolls may be out of sight: bring it in, once.
    if (r && panel && on.scrolled !== target) { on.scrolled = target; target.scrollIntoView({ block: 'nearest' }); r = target.getBoundingClientRect(); }
    const at = !r || map ? cornerSpot(box, view) : placeBox(r, (panel || target).getBoundingClientRect(), box, view, step);
    el.style.left = `${at.x}px`;
    el.style.top = `${at.y}px`;
    ring.hidden = !r || map;
    line.style.display = ring.hidden ? 'none' : '';
    if (ring.hidden) return;
    const pad = 5, t = { left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad };
    ring.style.cssText = `left:${t.left}px;top:${t.top}px;width:${t.right - t.left}px;height:${t.bottom - t.top}px`;
    // An arrow from the pop-up's nearest edge to the ring's.
    const near = (lo, hi, lo2, hi2) => (hi < lo2 ? [hi, lo2] : lo > hi2 ? [lo, hi2] : Array(2).fill((Math.max(lo, lo2) + Math.min(hi, hi2)) / 2));
    const [x1, x2] = near(at.x, at.x + box.w, t.left, t.right), [y1, y2] = near(at.y, at.y + box.h, t.top, t.bottom);
    if (Math.hypot(x2 - x1, y2 - y1) < 14) line.style.display = 'none';
    else line.lastChild.setAttribute('d', `M${x1} ${y1}L${x2} ${y2}`);
  }

  const before = saved(kind);
  let soon = 0;
  if (before !== 'done' && first) start();
  else if (before && before !== 'done') soon = setTimeout(() => start(before), RESUME_AFTER);
  return {
    start: () => { clearTimeout(soon); start(); },
    did: what => { if (what in did) did[what]++; },
    dispose: () => { clearTimeout(soon); stop(); },
  };
}
