// Plays attack effects in a world-space layer, so they pan and zoom with the
// map. Which effects there are: catalogue.js. The painted ones are drawn frame
// by frame on a canvas (stage.js); the melee and ranged ones (melee.js, ranged.js)
// and the first ones, below, are SVG elements animated with the Web Animations API.
// Nothing here runs at import time, so the pure parts work in Node.
import { playSound, playHitSound, isAttackSound } from './sounds.js';
import { effectById, effectColor, impactTime } from './catalogue.js';
import { runPainted } from './stage.js';
import { MELEE } from './melee.js';
import { RANGED } from './ranged.js';
import { pts } from './svgKit.js';

// ---------------------------------------------------------------- drawing

const NS = 'http://www.w3.org/2000/svg';
const MAX_ACTIVE = 8;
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
function makeCtx(doc, root, from, to, u, hit, color) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const ang = Math.atan2(dy, dx) * 180 / Math.PI;
  const anims = [];
  const at = (p, s = 1, rot = 0) => `translate(${p.x}px,${p.y}px) rotate(${rot}deg) scale(${s})`;

  const c = {
    u, from, to, dist, ang, hit, color, anims, at,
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
    // Fly a node from -> to. arc: sideways bow (px); lob: screen-up hump (px);
    // spin: full turns; scaleFn(t): size over flight; alpha: peak opacity.
    fly(node, { ms, delay = 0, arc = 0, lob = 0, spin = 0, face = true, scaleFn = null, alpha = 1, steps = 8, easing = 'linear' }) {
      const px = dist ? -dy / dist : 0, py = dist ? dx / dist : 1;
      const p = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, s = Math.sin(Math.PI * t);
        p.push({ x: from.x + dx * t + px * arc * s, y: from.y + dy * t + py * arc * s - lob * s });
      }
      let prev = ang;
      const frames = p.map((q, i) => {
        const a = p[Math.min(i + 1, steps)], b = p[Math.max(i - 1, 0)];
        let r = face ? Math.atan2(a.y - b.y, a.x - b.x) * 180 / Math.PI : ang;
        while (r - prev > 180) r -= 360; // keep rotation continuous
        while (r - prev < -180) r += 360;
        prev = r;
        const t = i / steps;
        return { offset: t, opacity: alpha, transform: at(q, scaleFn ? scaleFn(t, i) : 1, r + spin * 360 * t) };
      });
      // vanish on arrival
      frames.splice(frames.length - 1, 0, { ...frames[frames.length - 1], offset: 0.995 });
      frames[frames.length - 1] = { ...frames[frames.length - 1], opacity: 0 };
      return c.anim(node, frames, { duration: ms, delay, easing });
    },
    flash(p, rU, color, ms, delay = 0, a = 0.9) {
      const n = c.el('circle', { r: rU * u, fill: color });
      c.anim(n, [{ transform: at(p, 0.25), opacity: a }, { transform: at(p, 1), opacity: 0 }], { duration: ms, delay, easing: 'ease-out' });
    },
    ring(p, rU, color, ms, delay = 0, wU = 0.07) {
      const n = c.el('circle', { r: rU * u, fill: 'none', stroke: color, 'stroke-width': wU * u * 2 });
      c.anim(n, [{ transform: at(p, 0.2), opacity: 1 }, { transform: at(p, 1), opacity: 0 }], { duration: ms, delay, easing: 'ease-out' });
    },
    sparks(p, n, dU, color, ms, delay = 0, rU = 0.05, rot = 0) {
      for (let i = 0; i < n; i++) {
        const a = (rot + (360 / n) * i) * Math.PI / 180;
        const node = c.el('circle', { r: rU * u, fill: color });
        c.anim(node, [
          { transform: at(p), opacity: 1 },
          { transform: at({ x: p.x + Math.cos(a) * dU * u, y: p.y + Math.sin(a) * dU * u }, 0.4), opacity: 0 },
        ], { duration: ms, delay, easing: 'ease-out' });
      }
    },
    // A group in beam space: x runs from the attacker to the target.
    beam() {
      return c.el('g', { opacity: 1, transform: `translate(${from.x},${from.y}) rotate(${ang})` });
    },
  };
  return c;
}

// Flight time for a projectile at `cps` cells per second.
const flightMs = (c, cps) => clamp(c.dist / c.u / cps * 1000, 140, 900);

const B = { ...MELEE, ...RANGED }; // effect builders: (c) => ms until impact

B.arrow = c => {
  const u = c.u, g = c.el('g');
  c.el('line', { x1: -0.32 * u, x2: 0.3 * u, stroke: '#8a5a2b', 'stroke-width': 0.05 * u, 'stroke-linecap': 'round' }, g);
  c.el('polygon', { points: pts(u, 0.36, 0, 0.2, -0.07, 0.2, 0.07), fill: '#cfd3da' }, g);
  c.el('polygon', { points: pts(u, -0.3, 0, -0.42, -0.09, -0.36, 0), fill: '#f2efe6' }, g);
  c.el('polygon', { points: pts(u, -0.3, 0, -0.42, 0.09, -0.36, 0), fill: '#f2efe6' }, g);
  const ms = flightMs(c, 16);
  c.fly(g, { ms });
  if (c.hit) c.sparks(c.to, 4, 0.28, '#d9c9a0', 220, ms, 0.035);
  return ms;
};

B.bolt = c => {
  const u = c.u, g = c.el('g');
  c.el('line', { x1: -0.95 * u, x2: -0.25 * u, stroke: '#c3c9d4', 'stroke-width': 0.04 * u, opacity: 0.45 }, g);
  c.el('line', { x1: -0.2 * u, x2: 0.22 * u, stroke: '#3b3f46', 'stroke-width': 0.1 * u }, g);
  c.el('polygon', { points: pts(u, 0.36, 0, 0.2, -0.09, 0.2, 0.09), fill: '#9aa0aa' }, g);
  c.el('rect', { x: -0.22 * u, y: -0.12 * u, width: 0.07 * u, height: 0.24 * u, fill: '#6b4a2b' }, g);
  const ms = flightMs(c, 26);
  c.fly(g, { ms });
  if (c.hit) c.sparks(c.to, 6, 0.4, '#ffe9a0', 160, ms, 0.04);
  return ms;
};

B.dagger = c => {
  const u = c.u, g = c.el('g');
  c.el('polygon', { points: pts(u, 0.34, 0, -0.04, -0.08, -0.18, -0.045, -0.18, 0.045, -0.04, 0.08), fill: '#e8edf5', stroke: '#8f98a6', 'stroke-width': 0.02 * u }, g);
  c.el('line', { x1: -0.18 * u, x2: -0.18 * u, y1: -0.11 * u, y2: 0.11 * u, stroke: '#d4a937', 'stroke-width': 0.04 * u }, g);
  c.el('line', { x1: -0.19 * u, x2: -0.34 * u, stroke: '#5a3a1e', 'stroke-width': 0.06 * u, 'stroke-linecap': 'round' }, g);
  const ms = flightMs(c, 9);
  c.fly(g, { ms, spin: 3, face: false, lob: Math.min(c.dist * 0.12, 0.6 * c.u) });
  if (c.hit) {
    const star = c.el('polygon', { points: pts(u, 0, -0.5, 0.08, -0.08, 0.5, 0, 0.08, 0.08, 0, 0.5, -0.08, 0.08, -0.5, 0, -0.08, -0.08), fill: '#fff' });
    c.anim(star, [{ transform: c.at(c.to, 0.3, 45), opacity: 1 }, { transform: c.at(c.to, 1, 45), opacity: 0 }], { duration: 220, delay: ms, easing: 'ease-out' });
    c.sparks(c.to, 3, 0.35, '#ffffff', 220, ms, 0.03, 20);
  }
  return ms;
};

// Flame teardrop with a trail of fading embers.
function fireball(c, size, cps, flick, trailN) {
  const u = c.u, g = c.el('g');
  c.el('circle', { r: size * 1.4 * u, fill: '#ff4d00', opacity: 0.35 }, g);
  c.el('circle', { r: size * u, fill: '#ff8a1e' }, g);
  c.el('circle', { r: size * 0.5 * u, fill: '#fff1a0' }, g);
  const ms = flightMs(c, cps);
  const wob = i => 1 + flick * (i % 2 ? 1 : -1); // flicker between frames
  c.fly(g, { ms, steps: 16, scaleFn: size > 0.2 ? (t, i) => (0.7 + 0.45 * t) * wob(i) : (t, i) => wob(i) });
  for (let k = 1; k <= trailN; k++) {
    const n = c.el('circle', { r: size * u, fill: k === 1 ? '#ff8a1e' : '#ff5a00' });
    c.fly(n, { ms, delay: k * 45, alpha: 0.6 - k * 0.12, steps: 16, scaleFn: () => 1 - k * 0.2 });
  }
  return ms;
}

B.firebolt = c => {
  const ms = fireball(c, 0.17, 12, 0.15, 3);
  if (c.hit) {
    c.flash(c.to, 0.55, '#ff8a1e', 260, ms);
    c.ring(c.to, 0.6, '#ffb347', 300, ms);
    c.sparks(c.to, 5, 0.5, '#ffb347', 350, ms, 0.045);
  }
  return ms;
};

B.fireball = c => {
  const ms = fireball(c, 0.32, 8, 0.06, 2);
  const to = c.to; // always explodes, hit or miss
  c.flash(to, 2.2, '#ff5a00', 520, ms, 0.55);
  c.flash(to, 1.5, '#ffa31a', 420, ms, 0.8);
  c.flash(to, 0.9, '#fff3b0', 300, ms, 0.95);
  c.ring(to, 2.4, '#ffcf66', 560, ms, 0.1);
  c.sparks(to, 8, 2.2, '#ffb347', 600, ms, 0.07, 10);
  return ms;
};

B.missile = c => {
  const u = c.u;
  const bow = Math.min(c.dist * 0.3, 1.2 * u);
  const ms = flightMs(c, 13);
  [-1, 0, 1].forEach((k, i) => {
    const g = c.el('g');
    c.el('circle', { r: 0.14 * u, fill: '#3aa0ff', opacity: 0.5 }, g);
    c.el('polygon', { points: pts(u, 0.24, 0, 0, -0.07, -0.17, 0, 0, 0.07), fill: '#d6f0ff' }, g);
    c.fly(g, { ms, delay: i * 80, arc: k * bow });
    if (c.hit) {
      c.flash(c.to, 0.35, '#8fd0ff', 220, ms + i * 80);
      c.sparks(c.to, 3, 0.3, '#e0f4ff', 240, ms + i * 80, 0.035, i * 40);
    }
  });
  return ms; // the first dart lands
};

B.lightning = c => {
  const u = c.u;
  const n = clamp(Math.round(c.dist / u * 2.2), 5, 16);
  const jag = (len, segs, amp) => {
    const out = [`0,0`];
    for (let i = 1; i < segs; i++) {
      const t = i / segs, taper = Math.min(1, t * 5, (1 - t) * 5);
      out.push(`${(len * t).toFixed(1)},${((Math.random() * 2 - 1) * amp * taper).toFixed(1)}`);
    }
    out.push(`${len.toFixed(1)},0`);
    return out;
  };
  const main = jag(c.dist, n, 0.28 * u);
  const k = Math.floor(n / 2);
  const [bx, by] = main[k].split(',').map(Number);
  const side = Math.random() < 0.5 ? -1 : 1;
  const branch = jag(Math.min(c.dist * 0.35, 2 * u), 3, 0.18 * u).map(s => {
    const [x, y] = s.split(',').map(Number); // rotate the branch 35 deg off the bolt
    const r = side * 35 * Math.PI / 180;
    return `${(bx + x * Math.cos(r) - y * Math.sin(r)).toFixed(1)},${(by + x * Math.sin(r) + y * Math.cos(r)).toFixed(1)}`;
  });
  const g = c.beam();
  const line = (points, color, w, a) => {
    const n = c.el('polyline', { points: points.join(' '), fill: 'none', stroke: color, 'stroke-width': w * u, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: 0 }, g);
    c.anim(n, [0, 1, 0.25, 1, 0.4, 0.8, 0].map((o, i, arr) => ({ offset: i / (arr.length - 1), opacity: o * a })), { duration: 360 });
  };
  line(main, '#7aa2ff', 0.3, 0.35);
  line(main, '#a9c4ff', 0.13, 1);
  line(main, '#ffffff', 0.05, 1);
  line(branch, '#bcd0ff', 0.05, 0.9);
  c.flash(c.from, 0.25, '#cfe0ff', 200, 0, 0.8);
  if (c.hit) {
    c.flash(c.to, 0.7, '#e8f0ff', 260, 40, 0.9);
    c.sparks(c.to, 4, 0.5, '#cfe0ff', 280, 40, 0.035);
  }
  return 40;
};

B.ice = c => {
  const u = c.u, g = c.el('g');
  c.el('polygon', { points: pts(u, 0.4, 0, 0, -0.11, -0.22, -0.05, -0.22, 0.05, 0, 0.11), fill: '#aee8ff', stroke: '#eaffff', 'stroke-width': 0.025 * u }, g);
  c.el('line', { x1: -0.15 * u, x2: 0.3 * u, stroke: '#fff', 'stroke-width': 0.025 * u, opacity: 0.8 }, g);
  const ms = flightMs(c, 14);
  c.fly(g, { ms });
  // frost sparkles left along the path
  const star = pts(u, 0, -0.14, 0.03, -0.03, 0.14, 0, 0.03, 0.03, 0, 0.14, -0.03, 0.03, -0.14, 0, -0.03, -0.03);
  [0.15, 0.35, 0.55, 0.75].forEach(f => {
    const p = { x: c.from.x + (c.to.x - c.from.x) * f, y: c.from.y + (c.to.y - c.from.y) * f };
    const s = c.el('polygon', { points: star, fill: '#e6fbff' });
    c.anim(s, [{ transform: c.at(p, 0.4), opacity: 0.9 }, { transform: c.at(p, 1, 45), opacity: 0 }], { duration: 320, delay: ms * f, easing: 'ease-out' });
  });
  if (c.hit) {
    for (let i = 0; i < 6; i++) { // shatter
      const a = (i * 60 + 15) * Math.PI / 180;
      const s = c.el('polygon', { points: pts(u, 0.14, 0, -0.06, -0.07, -0.06, 0.07), fill: '#c9f1ff' });
      c.anim(s, [
        { transform: c.at(c.to, 1, i * 60), opacity: 1 },
        { transform: c.at({ x: c.to.x + Math.cos(a) * 0.65 * u, y: c.to.y + Math.sin(a) * 0.65 * u }, 0.6, i * 60 + 200), opacity: 0 },
      ], { duration: 420, delay: ms, easing: 'ease-out' });
    }
    c.ring(c.to, 0.6, '#e6fbff', 300, ms);
  }
  return ms;
};

B.acid = c => {
  const u = c.u, g = c.el('g');
  c.el('circle', { r: 0.2 * u, fill: '#7bd32a' }, g);
  c.el('circle', { cx: -0.07 * u, cy: -0.07 * u, r: 0.055 * u, fill: '#d4ff8a' }, g);
  const ms = flightMs(c, 8);
  c.fly(g, { ms, face: false, steps: 16, lob: Math.min(c.dist * 0.3, 1.6 * u), scaleFn: (t, i) => (i % 2 ? 1.15 : 0.9) });
  if (c.hit) {
    const puddle = c.el('ellipse', { rx: 0.75 * u, ry: 0.55 * u, fill: '#5aa818' });
    c.anim(puddle, [
      { offset: 0, transform: c.at(c.to, 0.2), opacity: 0.8 },
      { offset: 0.25, transform: c.at(c.to, 1), opacity: 0.8 },
      { offset: 1, transform: c.at(c.to, 1.05), opacity: 0 },
    ], { duration: 900, delay: ms, easing: 'ease-out' });
    c.sparks(c.to, 6, 0.7, '#8fe03a', 450, ms, 0.07, 10);
  }
  return ms;
};

// Beam shapes are drawn along +x in beam space (0 = attacker, dist = target).
B.eldritch = c => {
  const u = c.u, g = c.beam();
  const wave = (phase, amp) => {
    const out = [], n = clamp(Math.round(c.dist / (0.25 * u)), 6, 60);
    for (let i = 0; i <= n; i++) {
      const x = c.dist * i / n;
      out.push(`${x.toFixed(1)},${(Math.sin(x / (0.55 * u) + phase) * amp * u * Math.min(1, i / 3, (n - i) / 3)).toFixed(1)}`);
    }
    return out.join(' ');
  };
  const layer = (points, color, w, a) => {
    const n = c.el('polyline', { points, fill: 'none', stroke: color, 'stroke-width': w * u, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1, opacity: 0 }, g);
    c.anim(n, [
      { offset: 0, opacity: a, strokeDashoffset: 1 },
      { offset: 0.25, opacity: a, strokeDashoffset: 0 },
      { offset: 0.6, opacity: a, strokeDashoffset: 0 },
      { offset: 1, opacity: 0, strokeDashoffset: 0 },
    ], { duration: 440 });
  };
  layer(wave(0, 0.12), '#7a1fd1', 0.34, 0.35);
  layer(wave(0, 0.12), '#b45cff', 0.16, 1);
  layer(wave(0, 0.12), '#f2dcff', 0.06, 1);
  layer(wave(Math.PI, 0.12), '#e9c6ff', 0.03, 0.9); // crackling twin
  c.flash(c.from, 0.3, '#b45cff', 260, 0, 0.8);
  if (c.hit) {
    c.flash(c.to, 0.7, '#b45cff', 320, 110, 0.85);
    c.ring(c.to, 0.8, '#e0b3ff', 340, 110);
    c.sparks(c.to, 5, 0.6, '#d9a8ff', 340, 110, 0.04);
  }
  return 110;
};

B.radiant = c => {
  const u = c.u, g = c.beam(), L = c.dist;
  const taper = (w0, w1, color, a) => {
    const n = c.el('polygon', { points: `0,${-w0 / 2 * u} ${L},${-w1 / 2 * u} ${L},${w1 / 2 * u} 0,${w0 / 2 * u}`, fill: color, opacity: 0 }, g);
    c.anim(n, [0, 1, 0.8, 1, 0.9, 0].map((o, i, arr) => ({ offset: i / (arr.length - 1), opacity: o * a })), { duration: 480 });
  };
  taper(0.22, 0.8, '#ffe9a0', 0.45);
  taper(0.1, 0.4, '#fff6cf', 0.9);
  const core = c.el('line', { x1: 0, x2: L, stroke: '#fff', 'stroke-width': 0.04 * u, opacity: 0 }, g);
  c.anim(core, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 480 });
  c.flash(c.from, 0.3, '#ffe9a0', 300, 0, 0.8);
  if (c.hit) {
    const rays = c.el('g', {});
    for (let i = 0; i < 8; i++) {
      const a = i * 45 * Math.PI / 180;
      c.el('line', { x1: Math.cos(a) * 0.2 * u, y1: Math.sin(a) * 0.2 * u, x2: Math.cos(a) * 0.9 * u, y2: Math.sin(a) * 0.9 * u, stroke: '#fff1b0', 'stroke-width': 0.05 * u, 'stroke-linecap': 'round' }, rays);
    }
    c.anim(rays, [{ transform: c.at(c.to, 0.3, 0), opacity: 1 }, { transform: c.at(c.to, 1.2, 30), opacity: 0 }], { duration: 420, delay: 60, easing: 'ease-out' });
    c.flash(c.to, 0.45, '#fffbe0', 360, 60);
  }
  return 60;
};

B.slash = c => {
  const u = c.u, R1 = 0.85 * u, R2 = 1.6 * u;
  const a = (c.ang + 180) * Math.PI / 180, half = 60 * Math.PI / 180;
  const P = (th, r) => `${(Math.cos(th) * r).toFixed(1)},${(Math.sin(th) * r).toFixed(1)}`;
  const crescent = `M ${P(a - half, R1)} A ${R1} ${R1} 0 0 1 ${P(a + half, R1)} A ${R2} ${R2} 0 0 0 ${P(a - half, R1)} Z`;
  const frames = (peak) => [
    { offset: 0, transform: c.at(c.to, 0.7, -35), opacity: 0 },
    { offset: 0.35, transform: c.at(c.to, 1, 0), opacity: peak },
    { offset: 1, transform: c.at(c.to, 1.08, 18), opacity: 0 },
  ];
  c.anim(c.el('path', { d: crescent, fill: '#9fc4ff' }), frames(0.45), { duration: 320, easing: 'ease-out' });
  c.anim(c.el('path', { d: crescent, fill: '#f4f8ff', stroke: '#ffffff', 'stroke-width': 0.02 * u }), frames(1), { duration: 320, easing: 'ease-out' });
  const mid = { x: c.to.x + Math.cos(a) * R1, y: c.to.y + Math.sin(a) * R1 };
  c.sparks(mid, 3, 0.35, '#ffffff', 220, 110, 0.03, c.ang + 90);
  return 110;
};

B.punch = c => {
  const u = c.u, n = 10, pt = [];
  for (let i = 0; i < n * 2; i++) {
    const a = i * Math.PI / n, r = i % 2 ? 0.38 : 0.75;
    pt.push(`${(Math.cos(a) * r).toFixed(3)},${(Math.sin(a) * r).toFixed(3)}`);
  }
  const star = pt.map(s => s.split(',').map(v => v * u).join(',')).join(' ');
  const frames = (peak) => [
    { offset: 0, transform: c.at(c.to, 0.2), opacity: peak },
    { offset: 0.3, transform: c.at(c.to, 1.15, 10), opacity: peak },
    { offset: 0.6, transform: c.at(c.to, 1, 10), opacity: peak },
    { offset: 1, transform: c.at(c.to, 1.3, 10), opacity: 0 },
  ];
  c.anim(c.el('polygon', { points: star, fill: '#ffd23f', stroke: '#ff7a00', 'stroke-width': 0.05 * u, 'stroke-linejoin': 'round' }), frames(1), { duration: 340, easing: 'ease-out' });
  c.anim(c.el('polygon', { points: star, fill: '#fff7d0' }), [
    { offset: 0, transform: c.at(c.to, 0.1), opacity: 1 },
    { offset: 0.3, transform: c.at(c.to, 0.6, 10), opacity: 1 },
    { offset: 1, transform: c.at(c.to, 0.7, 10), opacity: 0 },
  ], { duration: 340, easing: 'ease-out' });
  c.ring(c.to, 0.9, '#ffffff', 250, 20);
  return 70;
};

B.claws = c => {
  const u = c.u;
  const g = c.el('g', { opacity: 1, transform: `translate(${c.to.x},${c.to.y})` });
  [-1, 0, 1].forEach((k, i) => {
    const d = `M ${(-0.4 + k * 0.3) * u},${-0.55 * u} L ${(0.3 + k * 0.3) * u},${0.55 * u}`;
    const stroke = (color, w) => {
      const n = c.el('path', { d, fill: 'none', stroke: color, 'stroke-width': w * u, 'stroke-linecap': 'round', pathLength: 1, 'stroke-dasharray': 1, 'stroke-dashoffset': 1, opacity: 0 }, g);
      c.anim(n, [
        { offset: 0, opacity: 1, strokeDashoffset: 1 },
        { offset: 0.3, opacity: 1, strokeDashoffset: 0 },
        { offset: 0.6, opacity: 1, strokeDashoffset: 0 },
        { offset: 1, opacity: 0, strokeDashoffset: 0 },
      ], { duration: 380, delay: i * 70 });
    };
    stroke('#ff3b3b', 0.1);
    stroke('#ffffff', 0.03);
  });
  return 110;
};

// prefers-reduced-motion: a short plain dot (ranged) or a quick ring (melee, support).
function simple(c, def) {
  const u = c.u;
  if (def.kind !== 'ranged') {
    c.ring(c.to, 0.5, def.color, 160);
    return 50;
  }
  const ms = clamp(c.dist / u * 20, 90, 220);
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
// pixels ({x, y}). cellPx sizes everything; hit (default true) = it lands on
// something, so it ends with an impact (the original fireball always bursts).
// color: '#rrggbb' instead of the effect's own, where that may change; or a
// function that gives it, and then the effect changes colour as it plays.
// The effect's sound plays at launch, unless silent. speed: 1 is normal.
// Resolves at the impact moment, then the effect removes its own elements and
// calls onEnd. Never rejects.
export function playEffect(layerEl, id, from, to, { cellPx = 50, hit = true, color = null, sound = null, silent = false, speed = 1, onEnd = null } = {}) {
  const def = effectById(id);
  if (!silent) playSound(isAttackSound(sound) ? sound : def.sound);
  const doc = layerEl?.ownerDocument;
  if (!doc || !from || !to) { onEnd?.(); return Promise.resolve(); }
  const entry = { root: null, anims: [], resolve: () => {}, timer: 0, onEnd };
  try {
    const u = cellPx > 0 ? cellPx : 50;
    const p0 = { x: num(from.x, 0), y: num(from.y, 0) }, p1 = { x: num(to.x, 0), y: num(to.y, 0) };
    const tintNow = () => effectColor(def, typeof color === 'function' ? color() : color);
    let impactMs, follow = null;
    if (def.paint && !reducedMotion()) {
      impactMs = impactTime(def, Math.hypot(p1.x - p0.x, p1.y - p0.y) / u);
      entry.root = runPainted(layerEl, def, { u, from: p0, to: p1, impact: impactMs, hit: hit !== false, get color() { return tintNow(); }, speed }, () => dispose(entry));
    } else {
      let tint = tintNow();
      const draw = () => {
        const root = entry.root = doc.createElementNS(NS, 'svg');
        root.setAttribute('style', 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none');
        layerEl.appendChild(root);
        const c = makeCtx(doc, root, p0, p1, u, hit !== false, tint);
        const ms = reducedMotion() ? simple(c, { ...def, color: tint }) : B[def.id](c);
        entry.anims = c.anims;
        if (speed !== 1) c.anims.forEach(a => { a.playbackRate = speed; });
        Promise.allSettled(c.anims.map(a => a.finished)).then(() => { if (entry.anims === c.anims) dispose(entry); });
        return ms;
      };
      impactMs = draw();
      // Another colour: draw it anew and go on from the same moment.
      if (typeof color === 'function') follow = () => {
        if (!active.includes(entry)) return;
        if (!entry.root.isConnected) { dispose(entry); return; }
        if (tintNow() !== tint) {
          const { root, anims } = entry, at = Math.max(0, ...anims.map(a => Number(a.currentTime) || 0));
          tint = tintNow();
          draw();
          entry.anims.forEach(a => { a.currentTime = at; });
          anims.forEach(a => a.cancel());
          root.remove();
        }
        requestAnimationFrame(follow);
      };
    }
    const done = new Promise(r => { entry.resolve = r; });
    entry.timer = setTimeout(entry.resolve, impactMs / speed);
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
// while a skull rises. The token itself is already gone.
export function playDeath(layer, { x, y, side, image }) {
  playSound('death');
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
