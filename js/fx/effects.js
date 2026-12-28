// Plays attack effects in a world-space layer, so they pan and zoom with the
// map. Which effects there are: catalogue.js. The painted ones are drawn frame
// by frame on a canvas (stage.js); the melee and ranged ones (melee.js, ranged.js)
// are SVG elements animated with the Web Animations API.
// Nothing here runs at import time, so the pure parts work in Node.
import { playSound, playHitSound, playDeathSound } from './sounds.js';
import { effectById, effectColor, effectScale, impactTime, MAX_SCALE } from './catalogue.js';
import { runPainted } from './stage.js';
import { MELEE } from './melee.js';
import { RANGED } from './ranged.js';

// ---------------------------------------------------------------- drawing

const NS = 'http://www.w3.org/2000/svg';
const MAX_ACTIVE = 40; // only against a flood: an effect is never cut short by the next few
const active = []; // running effects, oldest first
let gradients = 0; // their ids are shared by the whole page

export const reducedMotion = () => {
  try { return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d) => (Number.isFinite(v) ? v : d);

// Everything an effect builder needs. Shapes are drawn around (0,0) and moved
// with CSS transforms; every node starts at opacity 0 and is revealed by its
// own animation, so delayed parts never show early.
// u: a square as big as it is drawn; cell: a square of the map.
function makeCtx(doc, root, from, to, u, hit, color, cell = u) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx) * 180 / Math.PI;
  const anims = [];
  const at = (p, s = 1, rot = 0) => `translate(${p.x}px,${p.y}px) rotate(${rot}deg) scale(${s})`;

  const c = {
    u, cell, from, to, dist, ang, hit, color, anims, at,
    // A gradient to fill a shape with. stops: [offset, colour, opacity]; line:
    // { x1, y1, x2, y2 } from 0 to 1 for a straight one, else it is round.
    grad(stops, line = null) {
      const id = `fxg${++gradients}`;
      const g = c.el(line ? 'linearGradient' : 'radialGradient', { id, ...line }, root);
      for (const [offset, stop, opacity] of stops) c.el('stop', { offset, 'stop-color': stop, 'stop-opacity': opacity }, g);
      return `url(#${id})`;
    },
    el(tag, attrs = {}, parent = null) {
      const n = doc.createElementNS(NS, tag);
      if (!parent && attrs.opacity === undefined) n.setAttribute('opacity', '0');
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      (parent || root).appendChild(n);
      return n;
    },
    anim(node, frames, opts) {
      const a = node.animate(frames, { fill: 'forwards', easing: 'linear', ...opts });
      anims.push(a);
      return a;
    },
    flash(p, rU, color, ms, delay = 0, a = 0.9) {
      const n = c.el('circle', { r: rU * u, fill: color });
      c.anim(n, [{ transform: at(p, 0.25), opacity: a }, { transform: at(p, 1), opacity: 0 }], { duration: ms, delay, easing: 'ease-out' });
    },
    ring(p, rU, color, ms, delay = 0, wU = 0.07) {
      const n = c.el('circle', { r: rU * u, fill: 'none', stroke: color, 'stroke-width': wU * u * 2 });
      c.anim(n, [{ transform: at(p, 0.2), opacity: 1 }, { transform: at(p, 1), opacity: 0 }], { duration: ms, delay, easing: 'ease-out' });
    },
    // A group in beam space: x runs from the attacker to the target.
    beam() {
      return c.el('g', { opacity: 1, transform: `translate(${from.x},${from.y}) rotate(${ang})` });
    },
  };
  return c;
}

const B = { ...MELEE, ...RANGED }; // effect builders: (c) => ms until impact

// prefers-reduced-motion: a short plain dot (ranged) or a quick ring (melee, support).
function simple(c, def) {
  const u = c.u;
  if (def.kind !== 'ranged') {
    c.ring(c.to, 0.5, def.color, 160);
    return 50;
  }
  const ms = clamp(c.dist / c.cell * 20, 90, 220);
  const dot = c.el('circle', { r: 0.14 * u, fill: def.color });
  c.anim(dot, [
    { offset: 0, transform: c.at(c.from), opacity: 1 },
    { offset: 0.99, transform: c.at(c.to), opacity: 1 },
    { offset: 1, transform: c.at(c.to), opacity: 0 },
  ], { duration: ms });
  if (c.hit) c.flash(c.to, 0.3, def.color, 140, ms);
  return ms;
}

function dispose(e) {
  const i = active.indexOf(e);
  if (i < 0) return;
  active.splice(i, 1);
  clearTimeout(e.timer);
  for (const a of e.anims) { try { a.cancel(); } catch { /* already gone */ } }
  e.root.remove();
  e.resolve();
  e.onEnd?.();
}

// Draw effect `id` inside world-space layer `layerEl`, from -> to in world
// pixels ({x, y}). cellPx: a square of the map; hit (default true) = it lands on
// something, so it ends with an impact.
// look: how it was changed, { color, fxSize, fxSpeed }, each left out for the
// effect's own; or a function that gives them, and then the effect changes as it
// plays. pace: slower or faster than it plays on the map, for a small picture.
// The effect's sound plays at launch, unless silent; some last as long as the shot flies or the effect plays.
// Resolves at the impact moment, then the effect removes its own elements and
// calls onEnd. Never rejects.
export function playEffect(layerEl, id, from, to, { cellPx = 50, hit = true, look = null, silent = false, pace = 1, onEnd = null } = {}) {
  const def = effectById(id);
  const sounds = spans => { if (!silent) playSound(def.sound, spans); };
  const doc = layerEl?.ownerDocument;
  if (!doc || !from || !to) { sounds(); onEnd?.(); return Promise.resolve(); }
  const entry = { root: null, anims: [], resolve: () => {}, timer: 0, onEnd };
  try {
    const cell = cellPx > 0 ? cellPx : 50, live = typeof look === 'function';
    const p0 = { x: num(from.x, 0), y: num(from.y, 0) }, p1 = { x: num(to.x, 0), y: num(to.y, 0) };
    const now = () => (live ? look() : look) ?? {};
    const tintNow = () => effectColor(def, now().color), sizeNow = () => cell * effectScale(now().fxSize), speedNow = () => pace * effectScale(now().fxSpeed);
    let impactMs, follow = null;
    if (def.paint && !reducedMotion()) {
      impactMs = impactTime(def, Math.hypot(p1.x - p0.x, p1.y - p0.y) / cell);
      entry.root = runPainted(layerEl, def, {
        crowd: active.length, widest: live ? cell * MAX_SCALE : sizeNow(), from: p0, to: p1, impact: impactMs, hit: hit !== false,
        get u() { return sizeNow(); }, get color() { return tintNow(); }, get speed() { return speedNow(); },
      }, () => dispose(entry));
    } else {
      let tint = tintNow(), u = sizeNow(), speed = speedNow();
      const draw = () => {
        const root = entry.root = doc.createElementNS(NS, 'svg');
        root.setAttribute('style', 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none');
        layerEl.appendChild(root);
        const c = makeCtx(doc, root, p0, p1, u, hit !== false, tint, cell);
        const ms = reducedMotion() ? simple(c, { ...def, color: tint }) : B[def.id](c);
        entry.anims = c.anims;
        if (speed !== 1) c.anims.forEach(a => { a.playbackRate = speed; });
        Promise.allSettled(c.anims.map(a => a.finished)).then(() => { if (entry.anims === c.anims) dispose(entry); });
        return ms;
      };
      impactMs = draw();
      // Another colour or size: draw it anew and go on from the same moment.
      if (live) follow = () => {
        if (!active.includes(entry)) return;
        if (!entry.root.isConnected) { dispose(entry); return; }
        if (speedNow() !== speed) {
          speed = speedNow();
          entry.anims.forEach(a => { a.playbackRate = speed; });
        }
        if (tintNow() !== tint || sizeNow() !== u) {
          const { root, anims } = entry, at = Math.max(0, ...anims.map(a => Number(a.currentTime) || 0));
          tint = tintNow();
          u = sizeNow();
          draw();
          entry.anims.forEach(a => { a.currentTime = at; });
          anims.forEach(a => a.cancel());
          root.remove();
        }
        requestAnimationFrame(follow);
      };
    }
    const done = new Promise(r => { entry.resolve = r; });
    const speed = speedNow(), lands = impactMs / speed;
    entry.timer = setTimeout(entry.resolve, lands);
    sounds({ flight: def.kind === 'ranged' ? lands : 0, effect: def.tail ? lands + def.tail / speed : 0 });
    active.push(entry);
    follow?.();
    while (active.length > MAX_ACTIVE) dispose(active[0]); // oldest dropped
    return done;
  } catch {
    entry.root?.remove();
    onEnd?.();
    return Promise.resolve();
  }
}

// A still of a melee or ranged effect, as an <img src>: a blow just after it
// lands, a shot on its way across.
export function svgStill(def, color, side = 128) {
  const root = document.createElementNS(NS, 'svg'), mid = side / 2;
  for (const [k, v] of Object.entries({ xmlns: NS, width: side, height: side, viewBox: `0 0 ${side} ${side}` })) root.setAttribute(k, v);
  root.style.cssText = 'position:fixed;left:-999px;top:0';
  document.body.appendChild(root); // only there does the browser work the poses out
  const c = def.kind === 'melee'
    ? makeCtx(document, root, { x: mid - side, y: mid }, { x: mid + side * 0.06, y: mid }, side * 0.42, true, color)
    : makeCtx(document, root, { x: -side * 0.15, y: side * 1.25 }, { x: side * 0.92, y: side * 0.24 }, side * 0.52, true, color);
  c.el('rect', { width: side, height: side, opacity: 1, fill: c.grad([[0, '#4a4560', 1], [1, '#0d0b14', 1]]) });
  const lands = B[def.id](c), at = def.kind === 'melee' ? lands + 24 : lands * (def.still ?? 0.88);
  for (const a of c.anims) { a.pause(); a.currentTime = at; }
  const poses = c.anims.map(a => { const { transform, opacity, strokeDashoffset } = getComputedStyle(a.effect.target); return { node: a.effect.target, transform, opacity, strokeDashoffset }; });
  c.anims.forEach(a => a.cancel());
  for (const { node, transform, opacity, strokeDashoffset } of poses) {
    node.setAttribute('opacity', opacity);
    if (node.hasAttribute('stroke-dashoffset')) node.setAttribute('stroke-dashoffset', parseFloat(strokeDashoffset));
    if (transform !== 'none') node.setAttribute('transform', transform);
  }
  root.remove();
  root.removeAttribute('style');
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`;
}

// ---------------------------------------------------------------- hit reaction

const hitTimers = new WeakMap();
const HIT_MS = 600;
const hitUntil = new Map(); // 'char:<id>' | 'monster:<id>' -> Date.now() when its shake ends

// Shake and red glow on a token for ~600 ms (CSS class .hit) plus a hit
// sound. Calling it again restarts the animation. key ('kind:id') lets
// resumeHit carry the shake over to a rebuilt token element. silent: one of
// several hit at once, whose sound already plays.
export function hitReaction(tokenEl, key, silent = false) {
  if (!tokenEl?.classList) return;
  if (!silent) playHitSound();
  clearTimeout(hitTimers.get(tokenEl));
  tokenEl.classList.remove('hit');
  tokenEl.style.animationDelay = '';
  void tokenEl.offsetWidth; // reflow so the CSS animation restarts
  tokenEl.classList.add('hit');
  hitTimers.set(tokenEl, setTimeout(() => tokenEl.classList.remove('hit'), HIT_MS));
  if (key) hitUntil.set(key, Date.now() + HIT_MS);
}

// A token element was just (re)built: if its shake is still running, carry on
// from where it was (negative delay) and end it on time. No sound, no timers
// unless a shake is live.
export function resumeHit(tokenEl, key, now = Date.now()) {
  const left = (hitUntil.get(key) ?? 0) - now;
  if (!(left > 0)) { hitUntil.delete(key); return; }
  tokenEl.style.animationDelay = `${left - HIT_MS}ms`;
  tokenEl.classList.add('hit');
  hitTimers.set(tokenEl, setTimeout(() => tokenEl.classList.remove('hit'), left));
}

// ---------------------------------------------------------------- death

export const DEATH_LIFETIME_MS = 5000; // the killer deletes its event after this long
const DEATH_MS = 1300;

// A monster dying where it stood: it flashes, topples, shrinks and fades
// while a skull rises. size: its side in squares; side: in world pixels. The token itself is already gone.
export function playDeath(layer, { x, y, side, size, image }) {
  playDeathSound(size);
  const el = document.createElement('div');
  el.className = 'dying';
  el.style.cssText = `left:${x - side / 2}px;top:${y - side / 2}px;width:${side}px;height:${side}px;font-size:${side * 0.8}px`;
  const img = document.createElement('img');
  img.src = image;
  const skull = document.createElement('span');
  skull.textContent = '💀';
  el.append(img, skull);
  layer.appendChild(el);
  const calm = reducedMotion();
  img.animate(calm ? [{ opacity: 1 }, { opacity: 0 }] : [
    { transform: 'none', filter: 'brightness(1)', opacity: 1 },
    { offset: 0.12, transform: 'scale(1.18)', filter: 'brightness(2.2) saturate(2)', opacity: 1 },
    { offset: 0.45, transform: 'rotate(80deg) scale(.9)', filter: 'grayscale(1) brightness(.7)', opacity: 0.9 },
    { transform: 'rotate(95deg) scale(.25)', filter: 'grayscale(1) brightness(.3)', opacity: 0 },
  ], { duration: DEATH_MS, easing: 'ease-in', fill: 'forwards' });
  skull.animate(calm ? [{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }] : [
    { transform: 'translateY(20%) scale(.3)', opacity: 0 },
    { offset: 0.35, transform: 'translateY(0) scale(1)', opacity: 1 },
    { offset: 0.7, transform: 'translateY(-35%) scale(1)', opacity: 1 },
    { transform: 'translateY(-90%) scale(1.1)', opacity: 0 },
  ], { duration: DEATH_MS, easing: 'ease-out', fill: 'forwards' });
  setTimeout(() => el.remove(), DEATH_MS);
}
