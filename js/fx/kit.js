// The brushes the painted attack effects are drawn with (paintWeapons.js,
// paintMagic.js). Pure apart from the canvas context it is given.

export const TAU = Math.PI * 2;
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const easeOut = t => 1 - (1 - clamp(t)) ** 3;
export const mix = (a, b, t) => a + (b - a) * t;
export const isColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
// The same "random" number for the same n, so that a shape holds still from frame to frame.
export const steady = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// One colour, '#rrggbb' → the five an effect is painted in, darkest first.
// Spells have deeper shadows than weapons.
export function shades(hex, spell = false) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const to = (end, t) => `#${rgb.map(v => Math.round(mix(v, end, t)).toString(16).padStart(2, '0')).join('')}`;
  return { deep: to(0, spell ? 0.82 : 0.65), dark: to(0, spell ? 0.55 : 0.32), base: hex, light: to(255, 0.5), core: to(255, 0.9) };
}

const shapes = new Map(); // SVG path text → Path2D
function shape(d) {
  if (shapes.size > 500) shapes.clear(); // some are made up anew each frame
  if (!shapes.has(d)) shapes.set(d, new Path2D(d));
  return shapes.get(d);
}

// g: canvas context in world px. shot: { u (px in a square), from, to, ms (since
// the start), impact (ms until the blow lands), tail (ms after it), hit, color, spell }.
// Sizes inside at() are in squares; outside it, in world px.
export function makeKit(g, shot) {
  const { u, from, to, ms, impact } = shot;
  const dx = to.x - from.x, dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
  const co = Math.cos(angle), si = Math.sin(angle);

  const k = {
    ...shot, g, angle, co, si, cells: dist / u, c: shades(shot.color, shot.spell),
    q: clamp(ms / impact),  // 0 → 1 on the way
    after: ms - impact,     // ms since the blow landed, below 0 before it

    // A point t of the way there, moved sideways and up the screen, in squares.
    along: (t, side = 0, lob = 0) => ({
      x: mix(from.x, to.x, t) - si * side * u,
      y: mix(from.y, to.y, t) + co * side * u - lob * u,
    }),
    // p moved along (x) and across (y) the shot, in squares.
    offset: (p, x, y) => ({ x: p.x + (x * co - y * si) * u, y: p.y + (x * si + y * co) * u }),

    // Paint fn's shapes around p.
    at(p, turn, scale, alpha, fn) {
      if (alpha <= 0 || scale === 0) return;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(turn);
      g.scale(u * scale, u * scale);
      g.globalAlpha *= clamp(alpha);
      fn();
      g.restore();
    },
    turned(turn, fn) { g.save(); g.rotate(turn); fn(); g.restore(); },

    path(d, fill, stroke = null, width = 0, alpha = 1) {
      g.save();
      g.globalAlpha *= clamp(alpha);
      g.lineCap = g.lineJoin = 'round';
      if (fill) { g.fillStyle = fill; g.fill(shape(d)); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(shape(d)); }
      g.restore();
    },
    line: (d, stroke, width, alpha = 1) => k.path(d, null, stroke, width, alpha),
    // points: [[x, y], ...]
    trace(points, stroke, width, alpha = 1) {
      if (points.length < 2) return;
      g.save();
      g.globalAlpha *= clamp(alpha);
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      points.forEach(([x, y]) => g.lineTo(x, y));
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
      g.restore();
    },
    polygon(points, fill, stroke = null, width = 0.022) {
      g.beginPath();
      points.forEach(([x, y]) => g.lineTo(x, y));
      g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
    },
    circle(x, y, r, fill, stroke = null, width = 0.025) {
      if (r <= 0) return;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
    },
    oval(rx, ry, stroke, width) {
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, TAU);
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    },
    arc(r, start, end, stroke, width, x = 0, y = 0) {
      if (r <= 0) return;
      g.beginPath();
      g.arc(x, y, r, start, end);
      g.lineCap = 'round';
      g.strokeStyle = stroke;
      g.lineWidth = width;
      g.stroke();
    },
    glow(r, alpha = 0.7) {
      if (r <= 0) return;
      const fade = g.createRadialGradient(0, 0, 0, 0, 0, r);
      fade.addColorStop(0, k.c.base);
      fade.addColorStop(1, `${k.c.base}00`);
      g.save();
      g.globalAlpha *= clamp(alpha);
      g.fillStyle = fade;
      g.fillRect(-r, -r, r * 2, r * 2);
      g.restore();
    },
    // An eight-pointed star; pinch: how deep it is cut, 0 to 1.
    star(r, pinch = 0.21, x = 0, y = 0, stroke = null, width = 0) {
      const points = [];
      for (let i = 0; i < 16; i++) {
        const a = i * TAU / 16, d = i % 2 ? r * pinch : r;
        points.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
      }
      k.polygon(points, k.c.core, stroke, width);
    },
  };
  return k;
}
