// Paints weapon and body attacks: blades, blows, claws, shots and throws.
// Each painter draws one frame. k: the brushes and the shot (kit.js);
// v: which of the attack's variants, 1 to 3.
import { clamp, easeOut, TAU } from './kit.js';

const RAD = Math.PI / 180;
const { PI } = Math;

// ---- where it lands (t: 0 → 1 over the part's life, nothing outside it) ----

function ring(k, t, size, flat = false) {
  if (t < 0 || t > 1) return;
  const { deep, base, core } = k.c;
  k.at(k.to, 0, 0.1 + easeOut(t) * size, 1 - t, () =>
    [[deep, 0.075], [base, 0.043], [core, 0.016]].forEach(([color, width]) => k.oval(0.76, flat ? 0.34 : 0.76, color, width)));
}

function flash(k, t, size) {
  if (t < 0 || t > 1) return;
  k.at(k.to, t * 35 * RAD, size * (1 - 0.65 * t), 1 - t, () => k.star(0.43, 0.244, 0, 0, k.c.base, 0.035));
}

function burst(k, t, count, reach, rock = false) {
  if (t < 0 || t > 1) return;
  const { light, base, core, dark, deep } = k.c;
  for (let i = 0; i < count; i++) {
    const a = i * 137.508 * RAD, r = reach * (0.64 + (i % 5) * 0.1) * easeOut(t);
    const p = { x: k.to.x + Math.cos(a) * r * k.u, y: k.to.y + (Math.sin(a) * r + t * t * (rock ? 0.48 : 0.17)) * k.u };
    k.at(p, a + t * (rock ? 160 : 20) * RAD, (1 - t * 0.76) * (0.65 + (i % 3) * 0.2), 1 - t, () =>
      k.path(rock ? 'M-.09 -.04 L-.02 -.11 L.10 -.05 L.08 .08 L-.05 .09 Z' : 'M-.16 0 L0 -.035 L.13 0 L0 .035 Z',
        [light, base, core, dark][i % 4], deep, 0.014));
  }
}

// ---- up close ----

function swing(k, turn, size, t, heavy = false) {
  if (t < 0 || t > 1) return;
  const { base, deep, light, core } = k.c;
  k.at(k.to, k.angle + (turn - 24 + easeOut(t) * 48) * RAD, size * (0.75 + 0.25 * easeOut(t)), Math.min(1, t * 7) * (1 - t ** 3), () => {
    k.path('M-.93 .52 Q-.31 -1.11 .96 -.36 Q-.06 -.66 -.93 .52 Z', base, deep, heavy ? 0.05 : 0.027);
    k.path('M-.81 .36 Q-.22 -.88 .84 -.39 Q-.08 -.65 -.81 .36 Z', light);
    k.line('M-.74 .27 Q-.10 -.79 .73 -.40', core, heavy ? 0.055 : 0.027);
  });
}

function thrust(k, t, side = 0, power = 1) {
  if (t < 0 || t > 1) return;
  const { base, deep, core, light } = k.c;
  k.at(k.offset(k.to, -0.85 * (1 - easeOut(t)), side), k.angle, power, Math.min(1, t * 9) * (1 - t * t), () => {
    k.path('M-1.15 0 L-.36 -.105 L.31 0 L-.36 .105 Z', base, deep, 0.027);
    k.path('M-.86 0 L-.33 -.055 L.24 0 Z', core);
    k.line('M-1.48 -.14 L-.55 -.14', light, 0.029);
    k.line('M-1.22 .16 L-.37 .16', base, 0.021);
  });
}

function slash(k, v) {
  const { ms, impact, after } = k;
  swing(k, -30, 1.08, ms / (impact + 175));
  if (v === 2) swing(k, 52, 1.02, (ms - 79) / (impact + 168));
  if (!k.hit) return;
  flash(k, after / 185, 0.82);
  burst(k, after / 355, v === 2 ? 10 : 6, 0.83);
}

function cleave(k, v) {
  const { ms, impact, after } = k;
  swing(k, -38, v === 2 ? 1.43 : 1.27, ms / (impact + 175), true);
  if (v === 3) {
    swing(k, 143, 1.31, (ms - 54) / (impact + 201), true);
    swing(k, 62, 1.04, (ms - 121) / (impact + 170));
  }
  if (!k.hit) return;
  ring(k, after / 369, 1.28);
  flash(k, after / 213, 1.17);
  burst(k, after / 451, v === 3 ? 14 : 11, 1.2);
}

function pierce(k, v) {
  const { ms, impact, after } = k;
  if (v === 3) {
    thrust(k, ms / 240, -0.18, 0.81);
    thrust(k, (ms - 61) / 244, 0.17, 0.86);
    thrust(k, (ms - 122) / 264, 0, 1.08);
  } else thrust(k, ms / (impact + 126), 0, v === 2 ? 1.36 : 1);
  if (!k.hit) return;
  flash(k, after / 158, v === 2 ? 1.05 : 0.73);
  burst(k, after / 321, v === 3 ? 10 : 6, v === 2 ? 1.03 : 0.69);
  if (v === 2) ring(k, after / 276, 0.82);
}

const CRACK = 'M.12 0 L.31 -.06 L.43 .025 L.67 -.072 L.83 -.034';

function smash(k, v) {
  const { q, after, u, to } = k;
  const { base, deep, light, core } = k.c;
  if (after < 102) {
    const fall = easeOut(q);
    k.at({ x: to.x, y: to.y - u * (1 - fall) * 1.42 }, k.angle + (fall * 17 - 17) * RAD, v === 3 ? 1.19 : 1,
      after > 0 ? 1 - after / 102 : Math.min(1, q * 5), () => {
        k.path('M-.23 -.42 L.23 -.42 L.31 -.22 L.22 .09 L-.22 .09 L-.31 -.22 Z', base, deep, 0.035);
        k.path('M-.22 -.40 L.20 -.40 L.11 -.21 L-.25 -.21 Z', light);
        k.line('M-.15 -.14 L.16 -.14', core, 0.042);
        if (v !== 3) return;
        k.line('M-.28 -.51 L-.28 -1.04', base, 0.045);
        k.line('M0 -.55 L0 -1.28', light, 0.055);
        k.line('M.28 -.51 L.28 -.98', base, 0.045);
      });
  }
  if (!k.hit) return;
  ring(k, after / (v === 3 ? 512 : 390), [0.94, 1.31, 1.52][v - 1], true);
  flash(k, after / 213, v === 3 ? 1.3 : 1);
  burst(k, after / 492, [7, 12, 16][v - 1], v === 1 ? 0.88 : 1.22, true);
  if (v >= 2 && after >= 0 && after < 520) {
    k.at(to, 0, 0.5 + easeOut(after / 280) * 0.72, 1 - after / 520, () => {
      for (let i = 0; i < 6; i++) k.turned((i * 60 + 7) * RAD, () => { k.line(CRACK, deep, 0.064); k.line(CRACK, light, 0.019); });
    });
  }
  if (v === 3) ring(k, (after - 94) / 410, 1.1, true);
}

function punch(k, v) {
  const { q, after } = k;
  const { base, deep, light } = k.c;
  const power = v === 3 ? 1.22 : 0.94;
  if (after < 178) {
    const p = k.offset(k.to, -0.86 * (1 - easeOut(q)) - (after > 0 ? 0.33 * after / 178 : 0), 0);
    k.at(p, k.angle, power, after > 0 ? 1 - after / 178 : Math.min(1, q * 6), () => {
      k.path('M-.53 -.20 L-.18 -.28 Q.06 -.29 .16 -.14 L.19 .11 Q.09 .28 -.17 .25 L-.53 .18 Z', base, deep, 0.035);
      k.path('M-.41 -.17 L-.12 -.22 Q.07 -.20 .11 -.10 L-.35 -.05 Z', light);
      for (const y of [-0.13, -0.015, 0.1]) k.line(`M-.09 ${y} L.095 ${y + 0.01}`, deep, 0.023);
      k.line('M-1.05 -.21 L-.58 -.18', light, 0.041);
      k.line('M-1.17 0 L-.52 0', base, 0.061);
      k.line('M-.94 .21 L-.58 .16', light, 0.033);
    });
  }
  if (!k.hit) return;
  flash(k, after / 195, power);
  burst(k, after / 349, v === 3 ? 12 : 6, v === 3 ? 1.1 : 0.74);
  if (v !== 3) return;
  ring(k, after / 360, 1.14);
  ring(k, (after - 66) / 295, 0.83);
}

function claws(k, v) {
  const { ms, impact, after } = k;
  const count = v === 2 ? 4 : 3;
  for (let i = 0; i < count; i++) {
    const t = (ms - i * 19) / (impact + 185);
    if (t < 0 || t > 1) continue;
    k.at(k.offset(k.to, 0, (i - (count - 1) / 2) * 0.154), k.angle + (-38 + (v === 2 ? i * 3 : 0)) * RAD, v === 2 ? 1.14 : 1,
      Math.min(1, t * 9) * (1 - t * t), () => {
        k.path('M-.68 .13 Q-.15 -.21 .67 -.11 Q-.16 -.08 -.68 .13 Z', k.c.base, k.c.deep, 0.021);
        k.line('M-.54 .075 Q-.09 -.117 .49 -.112', k.c.core, 0.019);
      });
  }
  if (v === 2) swing(k, 34, 0.86, (ms - 123) / 291);
  if (!k.hit) return;
  flash(k, after / 151, 0.67);
  burst(k, after / 369, v === 2 ? 10 : 6, 0.87);
}

function bite(k) {
  const { q, after } = k;
  const { base, deep, core } = k.c;
  if (after < 228) {
    const gap = 0.56 * (1 - easeOut(q)) + 0.17 + (after > 0 ? easeOut(after / 228) * 0.22 : 0);
    for (const s of [-1, 1]) {
      k.at(k.offset(k.to, 0, s * gap), k.angle + (s === 1 ? PI : 0), 1, after > 0 ? 1 - after / 228 : Math.min(1, q * 6), () => {
        k.path('M-.52 -.08 Q0 -.36 .52 -.08 L.42 .025 Q0 -.13 -.42 .025 Z', base, deep, 0.03);
        for (let i = 0; i < 5; i++) {
          const x = -0.34 + i * 0.17;
          k.path(`M${x - 0.064} -.04 L${x + 0.064} -.04 L${x} ${i % 4 ? 0.17 : 0.27} Z`, core, deep, 0.019);
        }
      });
    }
  }
  if (!k.hit) return;
  flash(k, after / 182, 0.92);
  burst(k, after / 403, 10, 0.9);
  ring(k, after / 287, 0.78);
}

// ---- shot and thrown ----

// How much of a projectile is left, and where: it sinks in a little as it fades.
const left = k => (k.after <= 0 ? 1 : clamp(1 - k.after / 145));
const flying = (k, side = 0, lob = 0) => k.offset(k.along(k.q, side, lob), k.after > 0 ? 0.14 * clamp(k.after / 145) : 0, 0);

// The way it is heading on a curved path.
function heading(k, side, lob) {
  const t0 = clamp(k.q - 0.004), t1 = clamp(k.q + 0.004);
  const a = k.along(t0, side(t0), lob(t0)), b = k.along(t1, side(t1), lob(t1));
  return Math.hypot(b.x - a.x, b.y - a.y) > 0.001 ? Math.atan2(b.y - a.y, b.x - a.x) : k.angle;
}

function land(k, { flashed = 0.76, count = 6, reach = 0.8, ringed = false } = {}) {
  if (!k.hit) return;
  flash(k, k.after / 174, flashed);
  burst(k, k.after / 358, count, reach);
  if (ringed) ring(k, k.after / 310, 0.88);
}

function arrow(k, v) {
  const { q } = k;
  const { base, deep, light, core } = k.c;
  for (const s of v === 3 ? [-1, 0, 1] : [0]) {
    const side = t => s * 0.39 * Math.sin(PI * t), lob = t => Math.sin(PI * t) * (v === 2 ? 0.17 : 0.08);
    k.at(flying(k, side(q), lob(q)), heading(k, side, lob), [0.93, 1.12, 0.82][v - 1], left(k), () => {
      if (v >= 2) {
        k.path('M-1.92 0 L-.49 -.10 L0 0 L-.49 .10 Z', base, null, 0, 0.32);
        k.line('M-1.58 0 L-.36 0', light, 0.029, 0.75);
      }
      k.line('M-1.02 0 L-.12 0', deep, 0.071);
      k.line('M-1.02 0 L-.12 0', base, 0.043);
      k.path('M-.24 -.095 L.055 0 L-.24 .095 L-.17 0 Z', light, deep, 0.021);
      k.path('M-.78 0 L-1.04 -.12 L-.97 0 L-1.04 .12 Z', base, deep, 0.02);
      k.line('M-.22 -.045 L.01 0', core, 0.017);
    });
  }
  land(k, { count: v === 3 ? 10 : 6 });
}

function bolt(k, v) {
  const { base, deep, light, core } = k.c;
  k.at(flying(k), k.angle, v === 2 ? 1.09 : 1, left(k), () => {
    k.path('M-1.71 0 L-.51 -.14 L0 0 L-.51 .14 Z', base, null, 0, 0.36);
    k.line('M-.86 0 L-.18 0', deep, 0.12);
    k.line('M-.86 0 L-.18 0', base, 0.077);
    k.path('M-.34 -.14 L.08 0 L-.34 .14 L-.24 0 Z', light, deep, 0.027);
    k.path('M-.61 0 L-.91 -.12 L-.87 0 L-.91 .12 Z', base, deep, 0.026);
    k.line('M-.71 -.019 L-.21 -.019', core, 0.026);
    if (v !== 3) return;
    const wave = Math.sin(k.ms * 0.049) * 0.045;
    for (const s of [-1, 1]) { // the charge crackling round it
      const points = [[-1.37, 0.12], [-0.98, 0.16 + wave], [-0.76, 0.055], [-0.49, 0.17 - wave], [-0.18, 0.055]].map(([x, y]) => [x, y * s]);
      k.trace(points, base, 0.069, 0.87);
      k.trace(points, core, 0.025, 0.96);
    }
  });
  land(k, { count: v === 3 ? 10 : 6, ringed: v === 3 });
}

function dagger(k, v) {
  const { base, deep, dark, light, core } = k.c;
  const bow = Math.sin(PI * k.q);
  for (const s of v === 3 ? [-1, 1] : [1]) {
    k.at(flying(k, v === 3 ? s * 0.35 * bow : 0, 0.25 * bow), k.angle + s * k.q * (v === 3 ? 2 : 3) * TAU, v === 3 ? 0.85 : 1, left(k), () => {
      k.path('M-.13 -.105 L.24 -.081 L.51 0 L.24 .081 L-.13 .105 Z', base, deep, 0.028);
      k.path('M-.12 -.093 L.24 -.07 L.46 0 L-.12 0 Z', core);
      k.line('M-.42 0 L-.13 0', deep, 0.118);
      k.line('M-.42 0 L-.13 0', dark, 0.071);
      k.line('M-.13 -.17 L-.13 .17', deep, 0.064);
      k.line('M-.13 -.17 L-.13 .17', light, 0.035);
      k.circle(-0.45, 0, 0.065, base, deep, 0.019);
      if (v === 3) k.line('M-.51 -.18 Q-.12 -.45 .26 -.31', light, 0.027, 0.75);
    });
  }
  land(k, { count: v === 3 ? 10 : 6 });
}

function javelin(k, v) {
  const { base, deep, dark, light, core } = k.c;
  const lob = t => Math.sin(PI * t) * clamp(k.cells * 0.1, 0.06, 0.65);
  const side = t => (v === 3 ? 0.12 * Math.sin(TAU * t) * Math.sin(PI * t) : 0);
  k.at(flying(k, side(k.q), lob(k.q)), heading(k, side, lob), v === 2 ? 1.12 : 1, left(k), () => {
    k.line('M-1.61 0 L-.25 0', deep, 0.108);
    k.line('M-1.61 0 L-.25 0', base, 0.067);
    k.line('M-1.55 -.017 L-.31 -.017', light, 0.019);
    k.path('M-.48 -.14 L.07 0 L-.48 .14 L-.34 0 Z', light, deep, 0.027);
    k.path('M-.40 -.10 L.025 0 L-.34 0 Z', core);
    k.line('M-1.57 -.086 L-1.57 .086', dark, 0.045);
    if (v !== 3) return;
    for (const s of [-1, 1]) {
      const spiral = [];
      for (let i = 0; i <= 24; i++) spiral.push([-1.76 + i / 24 * 1.58, Math.sin(i / 24 * TAU * 1.7 + k.ms * 0.025) * 0.17 * s]);
      k.trace(spiral, light, 0.03, 0.82);
    }
  });
  land(k, { flashed: 1.02, count: v === 3 ? 10 : 6, reach: 1, ringed: v === 3 });
}

function stone(k, v) {
  const { base, deep, dark, light } = k.c;
  const lob = clamp(k.cells * (v === 2 ? 0.14 : 0.11), 0.09, v === 2 ? 0.85 : 0.67) * Math.sin(PI * k.q);
  k.at(flying(k, 0, lob), k.angle + k.q * (v === 2 ? 1 : 2) * TAU, [0.74, 1.38, 1.06][v - 1], left(k), () => {
    k.path('M-.25 -.08 L-.15 -.24 L.08 -.27 L.26 -.11 L.23 .14 L.04 .26 L-.19 .19 Z', base, deep, 0.036);
    k.path('M-.25 -.08 L-.15 -.24 L.08 -.27 L.11 -.06 L-.06 .02 Z', light);
    k.path('M-.06 .02 L.11 -.06 L.26 -.11 L.23 .14 L.04 .26 Z', dark);
    if (v !== 3) return;
    k.line('M-.09 -.21 L.01 -.06 L-.07 .04 L.06 .21', deep, 0.034);
    k.line('M.01 -.06 L.18 -.11', deep, 0.025);
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3 + k.ms * 0.01;
      k.circle(0.36 * Math.cos(a), 0.36 * Math.sin(a), 0.052, light, deep, 0.014);
    }
  });
  if (!k.hit) return;
  flash(k, k.after / 190, v === 2 ? 1.14 : 0.78);
  burst(k, k.after / 481, [6, 10, 16][v - 1], v === 1 ? 0.73 : 1.1, true);
  if (v >= 2) ring(k, k.after / 390, 1.15, true);
}

function whip(k) {
  const { q, after, u } = k;
  const { deep, base, light, core } = k.c;
  if (after < 258) {
    const reach = after < 0 ? easeOut(q) : 1 - easeOut(after / 258) * 0.93; // out, then back
    const bend = after < 0 ? Math.sin(PI * q) * 0.82 : Math.sin(PI * after / 258) * -0.42;
    const alpha = after < 0 ? 1 : 1 - after / 258;
    const points = [];
    for (let i = 0; i <= 38; i++) {
      const t = i / 38, p = k.along(t * reach, Math.sin(TAU * t - q * PI) * bend * Math.sin(PI * t));
      points.push([p.x, p.y]);
    }
    [[deep, 0.1], [base, 0.065], [light, 0.022]].forEach(([color, width]) => k.trace(points, color, u * width, alpha));
    k.at(k.along(reach), k.angle, 1, alpha, () => k.path('M-.11 -.035 L.12 0 L-.11 .035 Z', core, deep, 0.014));
  }
  land(k, { ringed: true });
}

function gust(k, v) {
  const { q, after } = k;
  const { base, deep, light, core } = k.c;
  const bow = Math.sin(PI * q);
  if (after < 230) {
    for (const s of [[0], [-1, 1], [-1, 0, 1]][v - 1]) {
      const side = v === 3 ? s * 0.34 * Math.sin(TAU * q) * bow : s * 0.28 * bow;
      k.at(flying(k, side, 0.07 * bow), k.angle + (v === 3 ? q * 540 + s * 80 : s * 17) * RAD, [1.04, 0.88, 0.93][v - 1],
        after > 0 ? 1 - after / 230 : Math.min(1, q * 6), () => {
          k.path('M-.98 -.17 Q-.12 -.62 .30 -.19 Q.58 .17 .06 .38 Q.30 .11 .05 -.06 Q-.22 -.31 -.98 -.17 Z', base, deep, 0.023, 0.84);
          k.line('M-.83 -.18 Q-.07 -.51 .23 -.16 Q.40 .08 .10 .26', core, 0.035, 0.94);
          k.line('M-1.18 .025 Q-.47 -.12 -.10 .08', light, 0.032, 0.83);
          k.line('M-.82 .23 Q-.43 .09 -.18 .19', base, 0.024, 0.73);
        });
    }
  }
  if (!k.hit) return;
  ring(k, after / 375, v === 3 ? 1.31 : 1.05);
  if (v === 3) ring(k, (after - 92) / 381, 1.02);
  burst(k, after / 378, v === 3 ? 12 : 7, 0.91);
}

export const WEAPONS = { slash, cleave, pierce, smash, punch, claws, bite, arrow, bolt, dagger, javelin, stone, whip, gust };
