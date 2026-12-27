// Paints spells: fire, ice, lightning, water, earth, poison, arcane, shadow.
// Each painter draws one frame. k: the brushes and the shot (kit.js);
// v: which of the spell's variants, 1 to 3 (not every spell has all three).
import { clamp, easeOut, mix, steady, TAU } from './kit.js';

const { PI } = Math;
const SPREAD = 2.39996; // turning by this each time never lines up

// What is left of it in the moment after it lands.
const fading = k => (k.after < 0 ? 1 : 1 - clamp(k.after / 120));

// ---- on the way ----

function orb(k, p, size, alpha) {
  const { base, dark, light, core } = k.c;
  k.at(p, 0, 1, alpha, () => {
    k.glow(size * 2.4, 0.85);
    k.circle(0, 0, size, base, dark, 0.027);
    k.circle(-size * 0.12, -size * 0.12, size * 0.72, light);
    k.circle(-size * 0.19, -size * 0.23, size * 0.42, core);
    k.arc(size * 0.82, 0.1, 1.55, core, 0.019);
  });
}

// path(t): where it is, t of the way there.
function trail(k, path, length, size, count, alpha) {
  for (let i = count; i >= 1; i--) {
    const f = i / count, t = k.q - f * length;
    if (t < 0) continue;
    k.at(path(t), 0, 1, alpha * (1 - f) * 0.75, () => {
      k.glow(size * (1 - f * 0.4) * 1.8, 0.6);
      k.circle(0, 0, size * (1 - f * 0.77), i % 3 ? k.c.base : k.c.light);
    });
  }
}

function rock(k, size) {
  const { base, deep, light, dark } = k.c;
  k.g.save();
  k.g.scale(size, size);
  k.polygon([[-0.29, -0.09], [-0.17, -0.26], [0.08, -0.3], [0.28, -0.15], [0.25, 0.14], [0.05, 0.29], [-0.22, 0.2]], base, deep, 0.035);
  k.polygon([[-0.29, -0.09], [-0.17, -0.26], [0.08, -0.3], [0.12, -0.07], [-0.08, 0.04]], light);
  k.polygon([[-0.08, 0.04], [0.12, -0.07], [0.28, -0.15], [0.25, 0.14], [0.05, 0.29]], dark);
  k.trace([[-0.14, -0.17], [-0.04, -0.03], [-0.13, 0.1]], deep, 0.02);
  k.g.restore();
}

function crystal(k, size) {
  const { base, dark, light, core } = k.c;
  k.g.save();
  k.g.scale(size, size);
  k.polygon([[-0.58, 0], [-0.16, -0.15], [0.12, -0.13], [0.54, 0], [0.12, 0.13], [-0.16, 0.15]], base, dark, 0.027);
  k.polygon([[-0.58, 0], [-0.16, -0.15], [0.12, -0.13], [0.54, 0]], light);
  k.polygon([[-0.16, -0.15], [0.12, -0.13], [0.54, 0], [-0.12, 0]], core);
  k.trace([[-0.5, 0], [0.46, 0]], light, 0.025);
  k.g.restore();
}

// ---- where it lands (t: 0 → 1 over the part's life, nothing outside it) ----

function ring(k, t, size, flat = false) {
  if (t < 0 || t > 1) return;
  const { dark, base, core } = k.c;
  k.at(k.to, 0, 1, 1 - t, () => {
    if (flat) k.g.scale(1, 0.47);
    const r = 0.1 + easeOut(t) * size;
    k.circle(0, 0, r, null, dark, 0.075);
    k.circle(0, 0, r, null, base, 0.044);
    k.circle(0, 0, r, null, core, 0.014);
  });
}

function flash(k, t, size) {
  if (t < 0 || t > 1) return;
  k.at(k.to, t, 1, 1 - t, () => {
    k.glow(size, 0.95);
    k.star(size * (0.56 - 0.27 * t));
  });
}

// what: 'spark' | 'fire' (rises) | 'drop' (falls) | 'rock' (falls) | 'ice'
function scatter(k, t, count, reach, what) {
  if (t < 0 || t > 1) return;
  const { base, light, core, dark, deep } = k.c;
  const drop = what === 'fire' ? -0.65 : what === 'rock' || what === 'drop' ? 0.54 : 0;
  for (let i = 0; i < count; i++) {
    const a = i * SPREAD, r = reach * (0.42 + steady(i + 19) * 0.62) * easeOut(t);
    const p = { x: k.to.x + Math.cos(a) * r * k.u, y: k.to.y + (Math.sin(a) * r + t * t * drop) * k.u };
    const s = (0.045 + steady(i + 9) * 0.065) * (1 - t * 0.6), color = [base, light, core, dark][i % 4];
    k.at(p, a + t * 2, 1, 1 - t, () => {
      if (what === 'rock') k.polygon([[-s, -s * 0.6], [0, -s], [s, -s * 0.3], [s * 0.6, s], [-s * 0.7, s * 0.6]], color, deep, 0.015);
      else if (what === 'ice') k.polygon([[-s * 1.7, 0], [0, -s * 0.45], [s * 1.7, 0], [0, s * 0.45]], color, dark, 0.012);
      else if (what === 'spark') k.trace([[-s * 1.6, 0], [s, 0]], color, s * 0.45);
      else k.circle(0, 0, s, color);
    });
  }
}

// ---- the spells ----

function fire(k, v) {
  const { q, ms, after } = k, alpha = fading(k);
  const size = [0.27, 0.36, 0.19][v - 1];
  if (alpha > 0) {
    for (const s of v === 3 ? [-1, 0, 1] : [0]) {
      const path = t => k.along(t, s * 0.48 * Math.sin(PI * t), (v === 2 ? 0.48 : 0.12) * Math.sin(PI * t));
      const p = path(q);
      trail(k, path, v === 2 ? 0.43 : 0.27, size * 0.85, 17, alpha);
      k.at(p, k.angle, 1, alpha, () => {
        k.glow(size * 2.6, 0.8);
        for (let i = 0; i < 7; i++) { // flames streaming back
          const f = i / 7, y = (f - 0.5) * size * 1.4, length = (v === 2 ? 1.35 : 0.76) * (0.65 + f * 0.45);
          k.polygon([[0.08, 0], [-length * 0.4, y - 0.08], [-length, y + Math.sin(ms * 0.037 + i * 2.1) * 0.11], [-length * 0.38, y + 0.08]],
            i % 2 ? k.c.base : k.c.light);
        }
      });
      orb(k, p, size, alpha);
      k.at(p, ms * 0.004, 1, alpha, () => k.star(size * 0.75));
    }
  }
  if (!k.hit) return;
  flash(k, after / 210, v === 2 ? 1.44 : 1.05);
  ring(k, after / 380, v === 2 ? 1.22 : 0.94);
  scatter(k, after / 510, v === 3 ? 25 : 17, 1.13, 'fire');
  if (v === 3) ring(k, (after - 85) / 375, 0.77);
}

function ice(k, v) {
  const { q, after } = k, alpha = fading(k);
  if (alpha > 0) {
    for (const s of v === 3 ? [-2, -1, 0, 1, 2] : [0]) {
      const path = t => k.along(t, s * 0.29 * Math.sin(PI * t));
      trail(k, path, 0.19, 0.09, 11, alpha);
      k.at(path(q), k.angle + s * 0.1 * Math.sin(PI * q), 1, alpha, () => {
        k.glow(0.62, 0.52);
        crystal(k, [0.93, 1.42, 0.59][v - 1]);
        if (v === 2) for (const y of [-0.19, 0.19]) k.trace([[-1.41, y], [-0.36, y]], k.c.light, 0.028);
      });
    }
  }
  if (!k.hit) return;
  flash(k, after / 180, 1);
  scatter(k, after / 510, v === 3 ? 25 : 14, 1.14, 'ice');
  if (v >= 2 && after >= 0 && after < 490) { // crystals growing out of it
    const t = after / 490, count = v === 3 ? 8 : 5;
    k.at(k.to, t * 0.32, 1, 1 - t, () => {
      for (let i = 0; i < count; i++) k.turned(i * TAU / count, () => {
        k.g.translate(0.25 + easeOut(t) * 0.43, 0);
        crystal(k, (v === 3 ? 0.78 : 0.56) * (1 - t * 0.45));
      });
    });
    ring(k, after / 410, 1.05);
  }
}

function bolt(k, a, b, seed, scale, branches = false) {
  const { u } = k;
  const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist, ny = dx / dist;
  const count = Math.max(5, Math.ceil(dist / u * 4));
  const points = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count, off = (steady(seed + i * 13) - 0.5) * u * 0.55 * scale * Math.sin(PI * t);
    points.push([mix(a.x, b.x, t) + nx * off, mix(a.y, b.y, t) + ny * off]);
  }
  k.trace(points, k.c.base, u * 0.19 * scale, 0.24);
  k.trace(points, k.c.base, u * 0.082 * scale, 0.95);
  k.trace(points, k.c.core, u * 0.032 * scale);
  if (!branches) return;
  for (let i = 2; i < count - 1; i += 4) {
    const [x, y] = points[i], side = i % 3 ? -1 : 1;
    bolt(k, { x, y }, { x: x + nx * u * 0.58 * side + dx * 0.09, y: y + ny * u * 0.58 * side + dy * 0.09 }, seed + i + 81, 0.47);
  }
}

function lightning(k, v) {
  const { g, q, u, from, to, after } = k;
  const seed = Math.floor(k.ms / 43) * 91; // a new shape every 43 ms
  if (after < 190) {
    g.save();
    g.globalAlpha = after < 0 ? 1 : 1 - after / 190;
    if (v === 3) { // out of the sky
      const sky = { x: to.x - u * 0.25, y: to.y - u * 2.35 };
      const end = { x: mix(sky.x, to.x, q), y: mix(sky.y, to.y, q) };
      bolt(k, sky, end, seed, 1.26, true);
      k.at(sky, 0, 1, 0.8, () => k.glow(0.68, 0.8));
      if (q > 0.6) bolt(k, { x: sky.x + u * 0.36, y: sky.y }, end, seed + 39, 0.57);
    } else {
      const p = k.along(q), mid = k.along(q * 0.55, 0.38 * Math.sin(PI * q));
      bolt(k, from, p, seed, 1, true);
      bolt(k, from, mid, seed + 23, 0.61);
      bolt(k, mid, p, seed + 59, 0.61);
    }
    g.restore();
  }
  if (!k.hit) return;
  flash(k, after / 220, v === 3 ? 1.55 : 1.06);
  scatter(k, after / 360, v === 3 ? 21 : 14, 1.06, 'spark');
  ring(k, after / 290, v === 3 ? 1.27 : 0.83);
  if (v !== 3) return;
  flash(k, (after - 135) / 165, 0.84);
  ring(k, (after - 125) / 335, 0.83);
}

function water(k, v) {
  const { q, ms, after } = k, alpha = fading(k);
  const { base, light, core } = k.c;
  if (alpha > 0) {
    const path = t => k.along(t, 0, 0.24 * Math.sin(PI * t));
    const p = path(q);
    trail(k, path, 0.26, 0.16, 14, alpha);
    if (v === 1) {
      orb(k, p, 0.32, alpha);
      k.at(p, ms * 0.004, 1, alpha, () => {
        k.arc(0.38, 0.1, 2.7, light, 0.044);
        k.circle(0.22, -0.27, 0.055, core);
        k.circle(-0.35, 0.16, 0.07, light);
      });
    } else {
      k.at(p, ms * 0.007, 1, alpha, () => {
        k.glow(0.75, 0.6);
        for (let i = 0; i < 4; i++) { // the arms of the whirl
          const arm = [];
          for (let j = 0; j <= 30; j++) {
            const a = j / 30 * PI * 1.36 + i * PI / 2, r = 0.08 + j / 30 * 0.47;
            arm.push([Math.cos(a) * r, Math.sin(a) * r]);
          }
          k.trace(arm, base, 0.13);
          k.trace(arm, light, 0.062);
          k.trace(arm, core, 0.019);
        }
        k.circle(0, 0, 0.12, core);
      });
    }
  }
  if (!k.hit) return;
  flash(k, after / 190, 0.87);
  ring(k, after / 490, 1.19, true);
  ring(k, (after - 93) / 389, 0.84, true);
  scatter(k, after / 535, v === 1 ? 12 : 23, 1.14, 'drop');
}

function earth(k, v) {
  const { q, ms, impact, after, u } = k, alpha = fading(k);
  const { base, deep, light, dark } = k.c;
  if (v === 2) { // spikes breaking out of the ground, one after the other
    const count = Math.max(4, Math.ceil(k.cells * 1.6));
    for (let i = 0; i <= count; i++) {
      const t = (ms - impact * i / count) / 410;
      if (t < 0 || t > 1) continue;
      k.at(k.along(i / count), 0, 1, 1 - t, () => {
        const h = (0.52 + steady(i) * 0.48) * Math.sin(PI * t ** 0.68);
        k.polygon([[-0.25, 0.13], [-0.15, -h * 0.6], [0, -h], [0.19, -h * 0.36], [0.26, 0.13]], base, deep, 0.035);
        k.polygon([[-0.25, 0.13], [0, -h], [0.01, 0.13]], light);
        k.polygon([[0.01, 0.13], [0, -h], [0.19, -h * 0.36], [0.26, 0.13]], dark);
        k.trace([[-0.36, 0.13], [0.37, 0.13]], deep, 0.042);
      });
    }
  } else if (alpha > 0) {
    const path = t => k.along(t, 0, (v === 3 ? 0.95 : 0.52) * Math.sin(PI * t));
    k.at(path(q), q * TAU * (v === 3 ? 1 : 2), 1, alpha, () => rock(k, v === 3 ? 1.66 : 1.05));
    for (let i = 1; i <= 6; i++) { // crumbs behind it
      const t = q - i * 0.036;
      if (t < 0) continue;
      const p = path(t);
      k.at({ x: p.x, y: p.y + u * (steady(i) - 0.5) * 0.39 }, i + q * 7, 1, alpha * (1 - i / 7), () => rock(k, 0.24));
    }
  }
  if (!k.hit) return;
  flash(k, after / 185, v === 3 ? 1.2 : 0.85);
  scatter(k, after / 550, v === 3 ? 24 : 15, 1.18, 'rock');
  ring(k, after / 430, v === 3 ? 1.42 : 1.04, true);
  if (v >= 2 && after >= 0 && after < 530) { // the ground cracks
    const t = after / 530, r = easeOut(t) * 1.04;
    const crack = [[0.08, 0], [r * 0.34, -0.055], [r * 0.57, 0.06], [r * 0.8, -0.085], [r, 0]];
    k.at(k.to, 0, 1, 1 - t, () => {
      for (let i = 0; i < 7; i++) k.turned(i * TAU / 7, () => { k.trace(crack, deep, 0.052); k.trace(crack, light, 0.015); });
    });
  }
}

function poison(k, v) {
  const { q, ms, after, u } = k, alpha = fading(k);
  const { base, dark, light, core } = k.c;
  if (alpha > 0) {
    const path = t => k.along(t, 0.08 * Math.sin(t * TAU), (v === 1 ? 0.04 : 0.48) * Math.sin(PI * t));
    const p = path(q);
    trail(k, path, 0.32, v === 1 ? 0.08 : 0.18, 15, alpha);
    if (v === 1) {
      k.at(p, k.angle, 1, alpha, () => {
        k.glow(0.53, 0.6);
        k.polygon([[-0.63, 0], [-0.12, -0.12], [0.37, 0], [-0.12, 0.12]], base, dark, 0.024);
        k.polygon([[-0.43, 0], [-0.12, -0.09], [0.31, 0]], core);
      });
    } else {
      k.at(p, ms * 0.002, 1, alpha, () => {
        k.glow(0.74, 0.65);
        for (let i = 0; i < 7; i++) {
          const a = i * TAU / 7, r = 0.15 + 0.042 * Math.sin(ms * 0.01 + i);
          k.circle(Math.cos(a) * r, Math.sin(a) * r, 0.17 + steady(i) * 0.075, i % 2 ? base : dark);
        }
        k.circle(0, 0, 0.24, base);
        k.circle(-0.09, -0.1, 0.081, light);
        k.circle(0.12, 0.09, 0.047, core);
      });
    }
  }
  if (!k.hit) return;
  scatter(k, after / 510, 19, 1.02, 'drop');
  flash(k, after / 170, 0.79);
  if (v !== 3 || after < 0) return;
  const t = after / k.tail; // the cloud
  for (let i = 0; i < 22; i++) {
    const a = i * SPREAD, r = easeOut(t) * (0.31 + steady(i) * 0.69) * 1.17, size = 0.14 + steady(i + 31) * 0.23;
    k.at({ x: k.to.x + Math.cos(a) * r * u, y: k.to.y + (Math.sin(a) * r * 0.66 - t * 0.59) * u }, 0, 1, (1 - t) * 0.69, () => {
      k.glow(size * 1.7, 0.58);
      k.circle(0, 0, size, i % 3 ? base : dark);
      k.arc(size * 0.76, 3.6, 5.1, light, 0.025);
    });
  }
  ring(k, after / 570, 1.22, true);
}

function arcane(k, v) {
  const { g, q, ms, after, u, from } = k, alpha = fading(k);
  const { base, light, core } = k.c;
  if (v === 2) {
    if (after < 230) { // a beam
      const a = after < 0 ? 1 : 1 - after / 230, p = k.along(q);
      const beam = [[from.x, from.y], [p.x, p.y]];
      k.trace(beam, base, u * 0.41, a * 0.18);
      k.trace(beam, base, u * 0.23, a * 0.68);
      k.trace(beam, light, u * 0.13, a);
      k.trace(beam, core, u * 0.047, a);
      for (let i = 0; i < 6; i++) {
        const t = (ms * 0.002 + i / 6) % 1;
        if (t <= q) k.at(k.along(t), k.angle, 1, a, () => { g.scale(0.43, 1); k.circle(0, 0, 0.24, null, light, 0.043); });
      }
      k.at(from, ms * 0.005, 1, a, () => {
        k.circle(0, 0, 0.41, null, base, 0.048);
        k.circle(0, 0, 0.32, null, core, 0.019);
        k.star(0.36);
      });
    }
  } else if (alpha > 0) {
    for (const s of v === 3 ? [-1, 0, 1] : [0]) {
      const path = t => k.along(t, v === 3 ? Math.sin(t * TAU + s * 2.094) * 0.56 * Math.sin(PI * t) : 0.23 * Math.sin(PI * t));
      const p = path(q);
      trail(k, path, 0.31, 0.13, 18, alpha);
      orb(k, p, v === 3 ? 0.16 : 0.22, alpha);
      k.at(p, ms * 0.007 + s, 1, alpha, () => {
        k.star(v === 3 ? 0.24 : 0.31);
        k.circle(0, 0, v === 3 ? 0.24 : 0.32, null, light, 0.022);
      });
    }
  }
  if (!k.hit) return;
  flash(k, after / 230, 1.19);
  scatter(k, after / 490, v === 3 ? 25 : 16, 1.17, 'spark');
  ring(k, after / 435, 1.11);
  if (v >= 2 && after >= 0 && after < 490) { // a seal opening
    const t = after / 490, r = 0.24 + easeOut(t) * 0.65;
    const on = a => [Math.cos(a) * r, Math.sin(a) * r];
    k.at(k.to, t * 2.2, 1, 1 - t, () => {
      k.circle(0, 0, r, null, light, 0.025);
      for (let i = 0; i < 6; i++) k.star(0.095, 0.21, ...on(i * TAU / 6));
      for (const turn of [0, PI]) k.polygon([0, 1, 2].map(i => on(i * TAU / 3 + turn)), null, base, 0.026);
    });
  }
}

function shadow(k, v) {
  const { q, ms, after, to, u } = k, alpha = fading(k);
  const { base, deep, dark, light } = k.c;
  if (alpha > 0) {
    const path = t => k.along(t, 0.13 * Math.sin(t * TAU));
    for (let i = 1; i <= 15; i++) {
      const t = q - i * 0.019;
      if (t >= 0) k.at(path(t), 0, 1, alpha * (1 - i / 16) * 0.7, () => k.circle(0, (steady(i) - 0.5) * 0.22, 0.22 * (1 - i / 18), i % 2 ? deep : dark));
    }
    k.at(path(q), ms * 0.003, 1, alpha, () => {
      const r = v === 3 ? 0.39 : 0.31;
      k.glow(r * 2.7, 0.8);
      k.circle(0, 0, r, deep, base, 0.039);
      for (let i = 0; i < 3; i++) k.arc(r + 0.07, i * TAU / 3, i * TAU / 3 + 1.21, light, 0.035);
      k.circle(0, 0, r * 0.68, '#090712');
      k.circle(-0.07, -0.08, 0.046, light);
    });
  }
  if (!k.hit) return;
  if (v !== 3) {
    ring(k, after / 395, 0.99);
    scatter(k, after / 470, 16, 0.95, 'spark');
    flash(k, after / 185, 0.83);
    const t = after / 410;
    if (t >= 0 && t < 1) k.at(to, t * 4, 1, 1 - t, () => {
      k.circle(0, 0, 0.48 * (1 - t), deep, base, 0.04);
      k.arc(0.68 * (1 - t), 0, PI * 1.5, light, 0.036);
    });
    return;
  }
  const t = after / k.tail, open = 1 - t / 0.72; // a hole that pulls everything in, then bursts
  if (t >= 0 && open > 0) {
    k.at(to, t * 8, 1, 1, () => {
      const r = 1.04 * open + 0.05;
      k.glow(r * 1.6, 0.82);
      k.circle(0, 0, r * 0.67, deep, base, 0.046);
      k.circle(0, 0, r * 0.46, '#05040a');
      for (let i = 0; i < 4; i++) k.arc(r, i * PI / 2, i * PI / 2 + 1.17, light, 0.037);
    });
    for (let i = 0; i < 26; i++) {
      const a = i * SPREAD + t * 5, r = open * (1.34 + steady(i) * 0.26) * u;
      k.at({ x: to.x + Math.cos(a) * r, y: to.y + Math.sin(a) * r }, a, 1, 1, () => k.circle(0, 0, 0.04 + steady(i) * 0.038, i % 2 ? base : light));
    }
  }
  flash(k, (after - k.tail * 0.66) / 185, 1.12);
  ring(k, (after - k.tail * 0.68) / 230, 1.03);
}

export const MAGIC = { fire, ice, lightning, water, earth, poison, arcane, shadow };
