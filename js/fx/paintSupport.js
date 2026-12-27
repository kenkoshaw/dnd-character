// Paints healing, buffs and debuffs. They play on the target rather than fly to
// it, except the drains, which flow from the target back to whoever cast them.
// Each painter draws one frame. k: the brushes and the shot (kit.js); v: which
// variant. Sizes are in units of their own: a token is 52 across.
import { clamp, easeOut, steady, TAU } from './kit.js';

const { PI, sin, cos } = Math;
const WHITE = '#ffffff';
const UNITS = 54; // in a square
const part = x => x - Math.floor(x);

// fn(b): paints around (0, 0), the target; or for a drain, from the caster at
// (0, 0) to the target at (b.L, 0), always bowing up the screen.
function around(k, fn, flows = false) {
  const { g } = k,
    scale = k.u / UNITS,
    p = clamp(k.ms / (k.impact + k.tail));
  const at = flows ? k.from : k.to;
  g.save();
  g.translate(at.x, at.y);
  if (flows) {
    g.rotate(k.angle);
    if (k.co < 0) g.scale(1, -1);
  }
  g.scale(scale, scale);
  g.lineCap = g.lineJoin = 'round';
  g.globalAlpha *= clamp(Math.min(p * 9, (1 - p) * 7));
  fn({ c: g, p, C: k.color, L: k.cells * UNITS, ...brushes(g, p, k.color) });
  g.restore();
}

function brushes(c, p, C) {
  const [R, G, B] = [1, 3, 5].map(i => parseInt(C.slice(i, i + 2), 16));
  function tint(a) {
    return `rgba(${R},${G},${B},${clamp(a)})`;
  }

  function line(points, col = C, w = 2, a = 1, closed = false) {
    if (a <= 0 || !points.length) return;
    c.save();
    c.globalAlpha *= clamp(a);
    c.strokeStyle = col;
    c.lineWidth = w;
    c.beginPath();
    points.forEach(([x, y], i) => {
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    if (closed) c.closePath();
    c.stroke();
    c.restore();
  }

  function polygon(points, col = C, a = 1) {
    c.save();
    c.globalAlpha *= clamp(a);
    c.fillStyle = col;
    c.beginPath();
    points.forEach(([x, y], i) => {
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.closePath();
    c.fill();
    c.restore();
  }

  function dot(x, y, r, col = C, a = 1) {
    if (r <= 0 || a <= 0) return;
    c.save();
    c.globalAlpha *= clamp(a);
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    c.restore();
  }

  function glow(x, y, r, a = 0.5) {
    if (r <= 0 || a <= 0) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, tint(a));
    g.addColorStop(0.35, tint(a * 0.48));
    g.addColorStop(1, tint(0));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function ring(x, y, rx, ry, w = 2, a = 1, col = C, rot = 0, start = 0, end = TAU) {
    if (rx <= 0 || ry <= 0 || a <= 0) return;
    c.save();
    c.strokeStyle = col;
    c.globalAlpha *= clamp(a);
    c.lineWidth = w;
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, start, end);
    c.stroke();
    c.restore();
  }

  function spark(x, y, r, col = WHITE, a = 1, rot = 0) {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const t = (i * TAU) / 8 + rot;
      const k = i % 2 ? r * 0.23 : r;
      pts.push([x + cos(t) * k, y + sin(t) * k]);
    }
    polygon(pts, col, a);
  }

  function star(x, y, r, rot = 0, a = 1) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const t = (i * TAU) / 10 - PI / 2 + rot;
      const k = i % 2 ? r * 0.44 : r;
      pts.push([x + cos(t) * k, y + sin(t) * k]);
    }
    glow(x, y, r * 2, 0.35 * a);
    polygon(pts, C, a);
    line(pts, WHITE, 1, 0.65 * a, true);
  }

  function cross(x, y, s, a) {
    glow(x, y, s * 2, 0.35 * a);
    c.save();
    c.globalAlpha *= a;
    c.fillStyle = C;
    c.fillRect(x - s * 0.32, y - s, s * 0.64, s * 2);
    c.fillRect(x - s, y - s * 0.32, s * 2, s * 0.64);
    c.fillStyle = WHITE;
    c.fillRect(x - s * 0.12, y - s * 0.7, s * 0.24, s * 1.4);
    c.fillRect(x - s * 0.7, y - s * 0.12, s * 1.4, s * 0.24);
    c.restore();
  }

  function motes(n, x, y, spread, height, offset = 0) {
    for (let i = 0; i < n; i++) {
      const q = part(p + steady(i + offset + 5));
      const a = sin(q * PI);
      const xx = x + (steady(i + offset + 112) - 0.5) * spread + sin(q * TAU + i) * 5;
      const yy = y - q * height;
      const r = 1 + steady(i + offset + 45) * 3;
      glow(xx, yy, r * 2.6, 0.35 * a);
      if (i % 3 === 0) spark(xx, yy, r * 1.5, WHITE, a, p * TAU);
      else dot(xx, yy, r * 0.65, C, a);
    }
  }

  function arcTrail(cx, cy, rx, ry, start, length, tilt = 0) {
    for (let j = 0; j < 17; j++) {
      const angle = start - (j * length) / 17;
      const next = start - ((j + 1) * length) / 17;
      const a = 1 - j / 17;
      ring(cx, cy, rx, ry, 1 + 2 * a, a, C, tilt, next, angle);
    }
    const sx = cos(start) * rx,
      sy = sin(start) * ry;
    const xx = cx + sx * cos(tilt) - sy * sin(tilt);
    const yy = cy + sx * sin(tilt) + sy * cos(tilt);
    glow(xx, yy, 9, 0.5);
    dot(xx, yy, 2.2, WHITE, 0.9);
  }

  function sword(x, y, s, rot, a) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(s, s);
    c.globalAlpha *= a;

    glow(0, -7, 24, 0.32);

    const blade = [
      [0, -31],
      [5, -21],
      [4, 5],
      [-4, 5],
      [-5, -21],
    ];
    polygon(blade, C, 0.8);
    line(blade, WHITE, 1, 0.9, true);
    line(
      [
        [0, -28],
        [0, 5],
      ],
      WHITE,
      1.2,
      0.9,
    );
    line(
      [
        [-10, 3],
        [0, 6],
        [10, 3],
      ],
      C,
      3.8,
    );
    line(
      [
        [0, 7],
        [0, 18],
      ],
      C,
      4,
    );
    dot(0, 19, 3, C);
    dot(0, 19, 1.4, WHITE);

    c.restore();
  }

  function hex(x, y, r, a) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const t = (TAU * i) / 6 + PI / 6;
      pts.push([x + cos(t) * r, y + sin(t) * r]);
    }
    polygon(pts, C, 0.14 * a);
    line(pts, C, 1.4, a, true);
    line(pts.slice(0, 3), WHITE, 0.7, a * 0.8);
  }

  function bolt(x1, y1, x2, y2, seed, a = 1) {
    const pts = [[x1, y1]];
    for (let i = 1; i < 9; i++) {
      const q = i / 9;
      pts.push([x1 + (x2 - x1) * q + (steady(seed + i) - 0.5) * 17, y1 + (y2 - y1) * q + (steady(seed + i + 40) - 0.5) * 17]);
    }
    pts.push([x2, y2]);

    line(pts, C, 7, 0.13 * a);
    line(pts, C, 3, a);
    line(pts, WHITE, 1.1, a);
  }

  function chain(x1, y1, x2, y2, a) {
    const dx = x2 - x1,
      dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    for (let j = 0; j < len; j += 8) {
      const q = j / len;
      const x = x1 + dx * q,
        y = y1 + dy * q;
      const r = (j / 8) % 2 === 0 ? 3.5 : 1.8;

      ring(x, y, 6, r, 4, 0.45 * a, '#1c1234', angle);
      ring(x, y, 6, r, 2.4, a, C, angle);
      ring(x, y, 5, r, 0.65, 0.8 * a, WHITE, angle);
    }
  }

  function skull(x, y, s, a) {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.globalAlpha *= a;

    glow(0, 0, 46, 0.55);

    c.fillStyle = C;
    c.beginPath();
    c.moveTo(-15, 12);
    c.bezierCurveTo(-34, 5, -31, -29, 0, -30);
    c.bezierCurveTo(31, -29, 34, 5, 15, 12);
    c.lineTo(13, 24);
    c.lineTo(-13, 24);
    c.closePath();
    c.fill();

    c.strokeStyle = '#f5ddff';
    c.lineWidth = 1.5;
    c.stroke();

    for (const d of [-1, 1]) {
      c.fillStyle = '#20102f';
      c.beginPath();
      c.ellipse(d * 11, -3, 8, 6, -d * 0.35, 0, TAU);
      c.fill();
      dot(d * 11, -3, 2.3, WHITE, 0.85);
    }

    polygon(
      [
        [0, 3],
        [-4, 10],
        [4, 10],
      ],
      '#281331',
      1,
    );

    for (let i = -2; i <= 2; i++) {
      line(
        [
          [i * 5, 16],
          [i * 5, 24],
        ],
        '#35174c',
        1.5,
      );
    }
    c.restore();
  }

  function ghost(x, y, s, a, rot) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(s, s);
    c.globalAlpha *= a;

    glow(0, 0, 21, 0.45);
    c.fillStyle = C;
    c.beginPath();
    c.moveTo(-9, 7);
    c.quadraticCurveTo(-13, -12, 0, -13);
    c.quadraticCurveTo(12, -12, 9, 7);
    c.lineTo(4, 3);
    c.lineTo(0, 11);
    c.lineTo(-4, 4);
    c.closePath();
    c.fill();

    dot(-3, -4, 1.6, '#123a42');
    dot(3, -4, 1.6, '#123a42');

    c.restore();
  }

  return { tint, line, polygon, dot, glow, ring, spark, star, cross, motes, arcTrail, sword, hex, bolt, chain, skull, ghost };
}

export const SUPPORT = {
  healing: (k, v) =>
    around(
      k,
      {
        1: ({ p, glow, ring, spark, motes }) => {
          glow(0, 0, 68, 0.32);

          for (let i = 0; i < 3; i++) {
            const q = part(p * 1.3 + i / 3);
            const r = 15 + q * 66;

            ring(0, 13, r, r * 0.45, 8, (1 - q) * 0.13);
            ring(0, 13, r, r * 0.45, 2.3, 1 - q);
            ring(0, 13, r - 3, (r - 3) * 0.45, 0.8, (1 - q) * 0.7, WHITE);
          }

          for (let i = 0; i < 12; i++) {
            const t = (i * TAU) / 12 + p * 2;
            const r = 32 + 12 * sin(p * TAU + i);
            spark(cos(t) * r, sin(t) * r * 0.8, 2 + 3 * Math.abs(sin(i + p * TAU)), WHITE, 0.8, p * TAU);
          }

          motes(25, 0, 34, 100, 108);
        },
        2: ({ p, glow, ring, cross, motes }) => {
          glow(0, 0, 60, 0.2);
          ring(0, 25, 39, 11, 2, 0.65);

          for (let i = 0; i < 12; i++) {
            const q = part(p + steady(i + 4));
            const xx = (steady(i + 52) - 0.5) * 92 + sin(q * PI * 2 + i) * 7;
            const yy = 37 - q * 111;

            cross(xx, yy, 4 + steady(i + 9) * 7, sin(q * PI) ** 0.7);
          }

          motes(18, 0, 30, 95, 95, 50);
        },
        3: ({ p, C, dot, glow, ring, spark, motes }) => {
          glow(0, 0, 60, 0.26);

          for (let k = 0; k < 2; k++) {
            for (let i = 0; i < 65; i++) {
              const q = i / 64;
              const t = q * TAU * 1.8 + p * TAU * 1.6 + k * PI;
              const r = 32 + 9 * sin(q * PI);

              const x = cos(t) * r;
              const y = 42 - q * 111 + sin(t) * 8;
              const a = sin(q * PI);

              dot(x, y, 2.2, C, a);
              if (i % 5 === 0) {
                glow(x, y, 8, 0.2 * a);
                dot(x, y, 1.15, WHITE, a);
              }
            }
          }

          for (let k = 0; k < 2; k++) {
            const q = part(p * 1.4 + k * 0.5);
            const t = q * TAU * 1.8 + p * TAU * 1.6 + k * PI;
            const x = cos(t) * 38;
            const y = 42 - q * 111 + sin(t) * 8;

            glow(x, y, 13, 0.7);
            spark(x, y, 7, WHITE, 1, p * TAU);
          }

          ring(0, 31, 39, 11, 1.6, 0.7);
          motes(20, 0, 36, 90, 110, 75);
        },
      }[v],
    ),
  holy: (k, v) =>
    around(
      k,
      {
        1: ({ c, p, tint, line, glow, ring, motes }) => {
          const enter = easeOut(p * 3.5);
          const bottom = -115 + enter * 157;
          const width = 34 + 5 * sin(p * TAU * 2);

          const g = c.createLinearGradient(-width, 0, width, 0);
          g.addColorStop(0, tint(0));
          g.addColorStop(0.3, tint(0.22));
          g.addColorStop(0.5, 'rgba(255,255,245,.58)');
          g.addColorStop(0.7, tint(0.22));
          g.addColorStop(1, tint(0));

          c.fillStyle = g;
          c.fillRect(-width, -110, width * 2, bottom + 110);

          for (let i = 0; i < 13; i++) {
            const x = (steady(i + 23) - 0.5) * width * 1.8;
            const q = part(p * 1.7 + steady(i));
            const y = -105 + q * Math.max(1, bottom + 105);
            line(
              [
                [x, y - 27],
                [x, y],
              ],
              WHITE,
              1,
              sin(q * PI) * 0.8,
            );
          }

          glow(0, bottom, 52, 0.5);
          ring(0, bottom, 47 * enter, 12 * enter, 2.4, 0.8);
          motes(20, 0, 36, 100, 120, 30);
        },
        2: ({ p, C, polygon, glow, ring, spark }) => {
          const q = easeOut(p * 1.7);
          const pulse = 0.7 + 0.3 * sin(p * TAU * 3);

          glow(0, 0, 84, 0.4 * pulse);
          for (let i = 0; i < 24; i++) {
            const t = (i * TAU) / 24 + p * 0.4;
            const r = (i % 2 ? 44 : 77) * q;
            const w = i % 2 ? 0.035 : 0.065;

            polygon(
              [
                [cos(t - w) * 16, sin(t - w) * 16],
                [cos(t) * r, sin(t) * r],
                [cos(t + w) * 16, sin(t + w) * 16],
              ],
              C,
              0.8 * pulse,
            );

            if (i % 4 === 0) {
              spark(cos(t) * r, sin(t) * r, 4, WHITE, 0.8, p * TAU);
            }
          }

          ring(0, 0, 53 * q, 53 * q, 1.5, 0.8);
          ring(0, 0, 58 * q, 58 * q, 0.8, 0.65, WHITE);
          glow(0, 0, 35, 0.85 * (1 - p));
        },
        3: ({ p, C, line, glow, ring, spark }) => {
          const y = -48 + sin(p * TAU) * 4;

          glow(0, y, 40, 0.4);
          ring(0, y, 32, 9, 6, 0.18);
          ring(0, y, 32, 9, 2.4, 1);
          ring(0, y, 28, 6, 1, 0.9, WHITE);

          for (let i = 0; i < 8; i++) {
            const t = (i * TAU) / 8 + p * TAU;
            spark(cos(t) * 32, y + sin(t) * 9, i % 2 ? 3 : 5, WHITE, 0.9, t);
          }

          for (let i = 0; i < 27; i++) {
            const q = part(p * 1.2 + steady(i + 42));
            const x = (steady(i + 81) - 0.5) * 90 + sin(q * TAU + i) * 5;
            const yy = y + q * 88;
            const a = sin(q * PI);

            line(
              [
                [x, yy - 8],
                [x, yy],
              ],
              C,
              1,
              0.5 * a,
            );
            spark(x, yy, 2 + steady(i) * 3, WHITE, a, p * 3);
          }

          glow(0, 0, 56, 0.15);
        },
      }[v],
    ),
  shield: (k, v) =>
    around(
      k,
      {
        2: ({ p, glow, ring, arcTrail, hex }) => {
          glow(0, 0, 65, 0.17);

          const r = 12;
          for (let row = -3; row <= 3; row++) {
            for (let col = -3; col <= 3; col++) {
              const dx = (col + (Math.abs(row) % 2) * 0.5) * Math.sqrt(3) * r;
              const dy = row * 1.5 * r;
              const d = Math.hypot(dx, dy);

              if (d > 52) continue;

              const delay = d / 160 + steady(row * 7 + col + 32) * 0.15;
              const q = easeOut((p - delay) * 5);

              if (q <= 0) continue;

              const a = 0.64 + 0.36 * Math.cos(p * TAU * 2 + d * 0.08);

              hex(dx, dy, r * 0.96 * q, a);
            }
          }

          ring(0, 0, 56, 56, 1.5, 0.38);
          arcTrail(0, 0, 56, 56, p * TAU * 1.5, 1.2);
        },
        3: ({ c, p, C, tint, line, glow, spark, motes }) => {
          const s = easeOut(p * 4);
          c.save();
          c.translate(0, 4);
          c.scale(s, s);

          glow(0, 0, 65, 0.45);

          c.beginPath();
          c.moveTo(0, -45);
          c.lineTo(37, -31);
          c.lineTo(34, 5);
          c.quadraticCurveTo(31, 31, 0, 46);
          c.quadraticCurveTo(-31, 31, -34, 5);
          c.lineTo(-37, -31);
          c.closePath();

          c.fillStyle = tint(0.33);
          c.fill();
          c.strokeStyle = C;
          c.lineWidth = 3.5;
          c.stroke();

          const pts = [
            [0, -37],
            [29, -25],
            [26, 5],
            [18, 23],
            [0, 37],
            [-18, 23],
            [-26, 5],
            [-29, -25],
          ];

          line(pts, WHITE, 1.25, 0.9, true);
          line(
            [
              [0, -34],
              [0, 34],
            ],
            C,
            3,
            0.8,
          );
          line(
            [
              [-23, -8],
              [23, -8],
            ],
            C,
            3,
            0.9,
          );

          spark(0, -8, 15, WHITE, 0.9, p * 0.6);
          c.restore();

          motes(14, 0, 40, 105, 98, 31);
        },
      }[v],
    ),
  attack: (k, v) =>
    around(
      k,
      {
        1: ({ p, C, line, polygon, glow, ring, motes }) => {
          const burst = easeOut(p * 2.5);

          glow(0, 0, 68, 0.4);

          for (let i = 0; i < 22; i++) {
            const t = (i * TAU) / 22 + 0.06 * sin(i * 3);
            const r = (46 + steady(i + 10) * 34) * burst;
            const inner = 18 + p * 14;
            const a = 0.45 + 0.55 * Math.abs(sin(p * TAU + i));

            polygon(
              [
                [cos(t - 0.12) * inner, sin(t - 0.12) * inner],
                [cos(t) * r, sin(t) * r],
                [cos(t + 0.09) * inner, sin(t + 0.09) * inner],
              ],
              C,
              a * 0.85,
            );

            line(
              [
                [cos(t) * inner, sin(t) * inner],
                [cos(t) * r * 0.88, sin(t) * r * 0.88],
              ],
              WHITE,
              1,
              a * 0.7,
            );
          }

          ring(0, 0, 62 * burst, 62 * burst, 3, 1 - p);
          motes(20, 0, 40, 100, 110, 170);
        },
        2: ({ p, C, line, glow, ring, motes, sword }) => {
          glow(0, 0, 57, 0.24);

          for (let i = 0; i < 5; i++) {
            const q = clamp((p - i * 0.075) * 1.7);
            const x = (i - 2) * 22;
            const y = 48 - easeOut(q) * (64 + 18 * (1 - Math.abs(i - 2) / 2));
            const a = Math.min(1, q * 5);

            line(
              [
                [x, y + 9],
                [x, y + 40],
              ],
              C,
              3,
              0.18 * a,
            );
            sword(x, y, 0.65 + 0.28 * a, (i - 2) * 0.15, a);
          }

          ring(0, 30, 55, 13, 2, 0.7);
          motes(22, 0, 35, 110, 100, 11);
        },
      }[v],
    ),
  speed: (k, v) =>
    around(
      k,
      {
        1: ({ p, C, line, glow, arcTrail }) => {
          glow(0, 0, 58, 0.16);

          for (let i = 0; i < 5; i++) {
            const angle = p * TAU * (2 + i * 0.24) + (i * TAU) / 5;

            arcTrail(0, (i - 2) * 9, 43 + i * 4, 11 + i * 1.4, angle, 2.5, -0.18 + i * 0.09);
          }

          for (let i = 0; i < 12; i++) {
            const q = part(p * 2 + steady(i + 42));
            const x = 71 - q * 141;
            const y = (steady(i + 21) - 0.5) * 75;

            line(
              [
                [x, y],
                [x + 18, y - 2],
              ],
              C,
              1.3,
              sin(q * PI) * 0.65,
            );
          }
        },
        3: ({ c, p, C, dot, ring, arcTrail }) => {
          for (let i = 0; i < 8; i++) {
            const q = part(p + i / 8);
            const y = 40 - q * 94;
            const r = 22 + q * 39;
            const t = p * TAU * 2.1 + i * 0.89;

            c.save();
            c.globalAlpha *= sin(q * PI);

            ring(0, y, r, 10 + q * 5, 5, 0.09, C, -0.1);
            arcTrail(0, y, r, 10 + q * 5, t, 3.5, -0.1);

            c.restore();
          }

          for (let i = 0; i < 18; i++) {
            const q = part(p * 1.5 + steady(i + 11));
            const t = q * TAU * 2 + i;
            const x = cos(t) * (25 + q * 40);
            const y = 38 - q * 105;

            dot(x, y, 1.6, WHITE, sin(q * PI));
          }
        },
      }[v],
    ),
  curse: (k, v) =>
    around(
      k,
      {
        1: ({ c, p, C, line, glow, ring, motes }) => {
          const r = 51 + 6 * (1 - easeOut(p * 3));

          glow(0, 0, 68, 0.3);
          ring(0, 0, r, r, 2.5, 0.9);
          ring(0, 0, r - 5, r - 5, 0.9, 0.85);
          ring(0, 0, r + 5, r + 5, 1, 0.6);

          const pts = [];
          for (let i = 0; i < 5; i++) {
            const t = (i * TAU * 2) / 5 + p * TAU * 0.25;
            pts.push([cos(t) * (r - 10), sin(t) * (r - 10)]);
          }
          line(pts, C, 1.6, 0.86, true);

          for (let i = 0; i < 14; i++) {
            const t = (i * TAU) / 14 - p * TAU * 0.3;
            const x = cos(t) * (r + 12);
            const y = sin(t) * (r + 12);

            c.save();
            c.translate(x, y);
            c.rotate(t + PI / 2);

            line(
              [
                [-3, 4],
                [0, -5],
                [3, 4],
              ],
              C,
              1.5,
              0.9,
            );
            line(
              [
                [-3, 0],
                [3, 0],
              ],
              C,
              1,
              0.8,
            );

            if (i % 2 === 0) {
              line(
                [
                  [0, -5],
                  [4, -2],
                ],
                WHITE,
                1,
                0.8,
              );
            }
            c.restore();
          }

          motes(12, 0, 40, 120, 93, 127);
        },
        2: ({ p, C, glow, spark, skull }) => {
          for (let i = 0; i < 25; i++) {
            const q = part(p + steady(i + 83));
            const t = i * 2.3 + p * TAU * 0.3;

            const x = cos(t) * (22 + q * 22);
            const y = 26 - q * 83 + sin(t) * 12;

            glow(x, y, 12 + steady(i + 2) * 15, 0.27 * sin(q * PI));
          }

          const q = easeOut(p * 2.5);
          const y = 16 - q * 40 + sin(p * TAU * 2) * 3;

          skull(0, y, 0.65 + q * 0.32, 0.8);

          for (let i = 0; i < 9; i++) {
            const t = (i * TAU) / 9 + p * TAU * 0.45;
            spark(cos(t) * 44, y + sin(t) * 37, 3, C, 0.8, t);
          }
        },
        3: ({ c, p, C, line, polygon, dot, glow, ring, spark, chain }) => {
          const q = easeOut(p * 3);
          const d = 78 - q * 64;

          glow(0, 0, 62, 0.22);

          for (let i = 0; i < 4; i++) {
            const t = PI / 4 + (i * PI) / 2;
            const sx = cos(t) * 105;
            const sy = sin(t) * 92;
            const ex = cos(t) * d;
            const ey = sin(t) * d;

            chain(sx, sy, ex, ey, 0.92);
            glow(ex, ey, 14, 0.5);
            spark(ex, ey, 6, WHITE, 0.8, t + p * TAU);
          }

          if (q > 0.65) {
            ring(0, 0, 34, 34, 3, 0.7);
            ring(0, 0, 39, 39, 1, 0.45);

            c.save();
            c.translate(0, 0);
            c.rotate(PI / 4);

            polygon(
              [
                [-9, -9],
                [9, -9],
                [9, 9],
                [-9, 9],
              ],
              C,
              0.8,
            );

            line(
              [
                [-9, -9],
                [9, -9],
                [9, 9],
                [-9, 9],
              ],
              WHITE,
              1,
              0.7,
              true,
            );

            c.restore();

            dot(0, -2, 3, '#301746');
            line(
              [
                [0, 0],
                [0, 6],
              ],
              '#301746',
              3,
            );
          }
        },
      }[v],
    ),
  stun: (k, v) =>
    around(
      k,
      {
        1: ({ p, C, ring, spark, star }) => {
          const y = -43;

          ring(0, y, 41, 12, 1.5, 0.65, C, -0.08);
          ring(0, y, 41, 12, 4, 0.12, C, -0.08);

          for (let i = 0; i < 5; i++) {
            const t = (i * TAU) / 5 + p * TAU * 1.25;
            const x = cos(t) * 41;
            const yy = y + sin(t) * 12 + sin(p * TAU * 2 + i) * 2;

            star(x, yy, 6.5 + sin(t) * 2, p * TAU * 2 + i, 0.95);
          }

          for (let i = 0; i < 7; i++) {
            const q = part(p + steady(i + 9));
            const t = (i * TAU) / 7 + p * 2;

            spark(cos(t) * 50, y + sin(t) * 19, 3, WHITE, sin(q * PI), t);
          }
        },
        2: ({ p, C, line, polygon, glow, bolt }) => {
          const tick = Math.floor(p * 24);

          glow(0, 0, 57, 0.2);

          for (let i = 0; i < 6; i++) {
            const t = (i * TAU) / 6 + p * 1.4;
            const t2 = t + 0.9;

            const r = 35 + steady(i + tick * 3) * 12;

            bolt(cos(t) * r, sin(t) * r, cos(t2) * r, sin(t2) * r, i * 100 + tick * 7, 0.5 + 0.5 * steady(tick + i));
          }

          for (let i = 0; i < 3; i++) {
            const x = (i - 1) * 26;
            const y = -46 + sin(i + p * TAU * 3) * 4;

            const pts = [
              [x + 2, y - 10],
              [x - 5, y + 1],
              [x + 1, y + 1],
              [x - 2, y + 11],
              [x + 7, y - 2],
              [x, y - 2],
            ];

            polygon(pts, C, 0.9);
            line(pts, WHITE, 0.8, 0.8, true);
          }
        },
        3: ({ p, C, line, glow, ring, star }) => {
          const q = easeOut(p * 2.2);

          glow(0, 0, 58, Math.max(0, 1 - p * 4) * 0.85);

          for (let i = 0; i < 3; i++) {
            const k = clamp((p - i * 0.08) * 1.8);
            const r = easeOut(k) * 70;

            ring(0, 0, r, r, 3 - i * 0.6, 1 - k);
          }

          for (let i = 0; i < 11; i++) {
            const t = (i * TAU) / 11 + 0.1;
            const r = q * (42 + steady(i) * 24);
            const x = cos(t) * r;
            const y = sin(t) * r - p * 11;

            if (i % 2 === 0) {
              star(x, y, 7 * (1 - p * 0.4), p * TAU + i, 1 - p * 0.5);
            } else {
              line(
                [
                  [cos(t) * r * 0.72, sin(t) * r * 0.72],
                  [x, y],
                ],
                C,
                2.4,
                1 - p,
              );
            }
          }

          for (let i = 0; i < 3; i++) {
            const t = (i * TAU) / 3 + p * TAU;
            star(cos(t) * 27, -43 + sin(t) * 7, 5.5, p * TAU, 0.8 * q);
          }
        },
      }[v],
    ),
  drain: (k, v) =>
    around(
      k,
      {
        1: ({ c, p, C, L, line, polygon, dot, glow, ring }) => {
          glow(L, 0, 42, 0.32);
          glow(0, 0, 43, 0.38);

          for (let i = 0; i < 17; i++) {
            const q = part(p * 1.3 + steady(i + 21));
            const x = L * (1 - q);
            const arc = 15 + steady(i + 82) * 39;
            const y = -sin(q * PI) * arc + sin(q * TAU + i) * 6;
            const a = sin(q * PI);
            const r = 2 + steady(i + 39) * 3;

            glow(x, y, 10, 0.45 * a);

            line(
              [
                [x + 9, y - 2],
                [x, y],
              ],
              C,
              r * 0.8,
              0.45 * a,
            );

            c.save();
            c.translate(x, y);
            c.rotate(0.8);

            polygon(
              [
                [0, -r * 2.1],
                [-r, 0],
                [r, 0],
              ],
              C,
              a,
            );
            dot(0, 0, r, C, a);
            dot(-r * 0.25, -r * 0.3, r * 0.3, WHITE, a * 0.8);

            c.restore();
          }

          const q = part(p * 2);
          ring(0, 0, 23 + q * 20, 23 + q * 20, 2, 1 - q);
        },
        2: ({ p, C, L, line, dot, glow, ghost }) => {
          glow(L, 0, 46, 0.27);
          glow(0, 0, 46, 0.38);

          for (let k = 0; k < 3; k++) {
            const points = [];

            for (let j = 0; j <= 40; j++) {
              const q = j / 40;
              points.push([L * (1 - q), -sin(q * PI) * (30 + k * 11) + sin(q * TAU * 2 - p * TAU + k) * 7]);
            }
            line(points, C, 7, 0.06);
            line(points, C, 1, 0.35);
          }

          for (let i = 0; i < 5; i++) {
            const q = part(p + i / 5);
            const x = L * (1 - q);
            const y = -sin(q * PI) * (36 + (i % 3) * 9) + sin(q * TAU * 2 + i) * 7;

            ghost(x, y, 0.65 + sin(q * PI) * 0.35, sin(q * PI), -0.5 + sin(q * TAU) * 0.3);
          }

          for (let i = 0; i < 20; i++) {
            const q = part(p * 1.4 + steady(i + 5));
            const x = L * (1 - q);
            const y = -sin(q * PI) * 39 + sin(q * TAU * 2 + i) * 19;

            dot(x, y, 1.3, WHITE, sin(q * PI) * 0.85);
          }
        },
        3: ({ p, C, L, line, dot, glow, ring, arcTrail }) => {
          glow(L, 0, 45, 0.35);
          glow(0, 0, 48, 0.4);

          for (let k = 0; k < 3; k++) {
            const pts = [];
            for (let i = 0; i <= 70; i++) {
              const q = i / 70;

              const x = L * (1 - q);
              const y = sin(q * TAU * 2.2 - p * TAU * 2 + (k * TAU) / 3) * sin(q * PI) * 25 - sin(q * PI) * 12;

              pts.push([x, y]);
            }

            line(pts, C, 10, 0.1);
            line(pts, C, 4, 0.55);
            line(pts, k === 0 ? WHITE : C, 1.4, 0.9);
          }

          for (let i = 0; i < 20; i++) {
            const q = part(p * 1.8 + i / 20);
            const k = i % 3;
            const x = L * (1 - q);
            const y = sin(q * TAU * 2.2 - p * TAU * 2 + (k * TAU) / 3) * sin(q * PI) * 25 - sin(q * PI) * 12;

            glow(x, y, 8, 0.45);
            dot(x, y, 1.8, WHITE, 0.9);
          }

          for (const x of [0, L]) {
            const q = part(p * 2);
            ring(x, 0, 29 + q * 12, 29 + q * 12, 2, 1 - q);
            arcTrail(x, 0, 33, 33, p * TAU * 2, 1.8);
          }
        },
      }[v],
      true,
    ),
};
