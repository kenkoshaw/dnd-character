// The pictures of lingering spells (spells.js), painted once each on a canvas.
// The movement is CSS (.spell in app.css): it slides or fades the two sheets a
// look is made of, which costs next to nothing however big the spell is.
const CELL = 48;       // px of canvas for one square of the map
const LONGEST = 1100;  // and for a whole canvas at most

const TAU = Math.PI * 2;
const between = (random, a, b) => a + random() * (b - a);

// g: context in squares, w and h squares big. dot(): a random place in the
// shape; count(n): how many things for n on each square.
const puff = (g, x, y, r, color, alpha) => {
  const fade = g.createRadialGradient(x, y, 0, x, y, r);
  fade.addColorStop(0, `rgba(${color},${alpha})`);
  fade.addColorStop(0.45, `rgba(${color},${alpha * 0.62})`);
  fade.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = fade;
  g.fillRect(x - r, y - r, r * 2, r * 2);
};
const wash = (g, { w, h }, color) => { g.fillStyle = color; g.fillRect(-w, -h, w * 3, h * 3); };

// colors: from the lit side of a cloud to the dark one
const cloud = (base, colors, alpha) => [
  (g, a) => { wash(g, a, base); for (let i = a.count(1.6); i--;) { const p = a.dot(); puff(g, p.x, p.y, between(a.random, 0.7, 1.7), colors[i % colors.length], alpha); } },
  (g, a) => { for (let i = a.count(1); i--;) { const p = a.dot(); puff(g, p.x, p.y, between(a.random, 0.6, 1.4), colors[(i + 1) % colors.length], alpha); } },
];

function flames(g, a) {
  for (let i = a.count(5); i--;) {
    const p = a.dot(), size = between(a.random, 0.22, 0.5);
    puff(g, p.x, p.y, size * 1.5, '214,52,10', 0.5);
    puff(g, p.x, p.y, size, '255,132,20', 0.75);
    if (i % 2) puff(g, p.x, p.y, size * 0.5, '255,236,150', 0.95);
  }
  for (let i = a.count(2); i--;) { // tongues
    const p = a.dot(), lean = between(a.random, -0.35, 0.35), tall = between(a.random, 0.25, 0.5);
    g.fillStyle = `rgba(255,${Math.round(between(a.random, 120, 220))},50,.7)`;
    g.beginPath();
    g.moveTo(p.x, p.y + tall / 2);
    g.quadraticCurveTo(p.x - 0.22, p.y + tall * 0.1, p.x + lean, p.y - tall / 2);
    g.quadraticCurveTo(p.x + 0.22, p.y + tall * 0.1, p.x, p.y + tall / 2);
    g.fill();
  }
}

// One web: threads out from its middle, and rings that sag between them.
function web(g, { random }, x, y, r, width) {
  const n = 13, spokes = [...Array(n).keys()].map(i => (i + between(random, -0.25, 0.25)) / n * TAU);
  const at = (i, d) => ({ x: x + Math.cos(spokes[i % n]) * d, y: y + Math.sin(spokes[i % n]) * d });
  g.lineCap = 'round';
  g.lineWidth = width;
  g.beginPath();
  spokes.forEach((_, i) => { const p = at(i, r * 1.5); g.moveTo(x, y); g.lineTo(p.x, p.y); });
  g.stroke();
  g.lineWidth = width * 0.65;
  g.beginPath();
  for (let d = 0.28; d < r * 1.45; d += 0.3 + d * 0.07) {
    for (let i = 0; i < n; i++) {
      const p = at(i, d), q = at(i + 1, d), sag = 0.8;
      g.moveTo(p.x, p.y);
      g.quadraticCurveTo(x + ((p.x + q.x) / 2 - x) * sag, y + ((p.y + q.y) / 2 - y) * sag, q.x, q.y);
    }
  }
  g.stroke();
}

function vines(g, a) {
  g.lineCap = 'round';
  for (let i = a.count(1.5); i--;) {
    const p = a.dot(), turn = a.random() * TAU, long = between(a.random, 0.7, 1.5), bend = between(a.random, -0.7, 0.7);
    const curve = t => {
      const along = (t - 0.5) * long, side = bend * (4 * t * (1 - t));
      return { x: p.x + Math.cos(turn) * along - Math.sin(turn) * side, y: p.y + Math.sin(turn) * along + Math.cos(turn) * side };
    };
    const line = (color, width) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      for (let t = 0; t <= 1; t += 0.1) { const q = curve(t); g.lineTo(q.x, q.y); }
      g.stroke();
    };
    line('rgba(20,26,12,.7)', 0.13);
    line(i % 3 ? '#5b7a33' : '#76603a', 0.075);
    g.fillStyle = i % 3 ? '#9dbb62' : '#b59a68';
    for (let t = 0.12; t < 1; t += 0.2) { // thorns
      const q = curve(t), d = turn + (a.random() < 0.5 ? 1 : -1) * between(a.random, 0.9, 1.6);
      g.beginPath();
      g.moveTo(q.x + Math.cos(d) * 0.2, q.y + Math.sin(d) * 0.2);
      g.lineTo(q.x + Math.cos(d + 1.57) * 0.045, q.y + Math.sin(d + 1.57) * 0.045);
      g.lineTo(q.x - Math.cos(d + 1.57) * 0.045, q.y - Math.sin(d + 1.57) * 0.045);
      g.fill();
    }
  }
}

function crystals(g, a) {
  for (let i = a.count(4.5); i--;) {
    const p = a.dot(), n = 5 + Math.floor(a.random() * 2), r = between(a.random, 0.16, 0.4), turn = a.random() * TAU;
    const points = [...Array(n).keys()].map(k => ({
      x: p.x + Math.cos(turn + k / n * TAU) * r * between(a.random, 0.6, 1.1), y: p.y + Math.sin(turn + k / n * TAU) * r * between(a.random, 0.6, 1.1),
    }));
    points.forEach((q, k) => { // each side of the crystal catches the light differently
      const next = points[(k + 1) % n];
      g.fillStyle = ['rgba(236,250,255,.9)', 'rgba(168,218,242,.85)', 'rgba(112,176,216,.85)'][k % 3];
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(q.x, q.y);
      g.lineTo(next.x, next.y);
      g.fill();
    });
  }
}

// A magic circle: rings and signs, drawn out to its edge.
function runes(g, { w, h, random, shape }) {
  const r = Math.min(w, h) / 2, long = shape === 'wall';
  g.strokeStyle = g.fillStyle = 'rgba(214,190,255,.85)';
  const sign = (x, y, turn, s) => {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.lineWidth = s * 0.14;
    g.beginPath();
    g.moveTo(0, -s / 2);
    g.lineTo(0, s / 2);
    for (let k = 0; k < 2; k++) {
      const y0 = between(random, -s / 2, s / 2), side = random() < 0.5 ? -1 : 1;
      g.moveTo(0, y0);
      g.lineTo(side * s * 0.35, y0 + between(random, -s / 4, s / 4));
    }
    g.stroke();
    g.restore();
  };
  if (long) { for (let x = 0.4; x < w; x += 0.7) sign(x, h / 2, 0, h * 0.6); return; }
  const s = Math.min(0.55, r * 0.3);
  for (const [d, width] of [[r - 0.06, 0.05], [r - s * 1.5, 0.035], [r * 0.42, 0.035]]) {
    if (d <= 0) continue;
    g.lineWidth = width;
    g.beginPath();
    g.arc(w / 2, h / 2, d, 0, TAU);
    g.stroke();
  }
  const n = Math.max(6, Math.round((r - s) * TAU / (s * 1.9)));
  for (let i = 0; i < n; i++) sign(w / 2 + Math.cos(i / n * TAU) * (r - s * 0.78), h / 2 + Math.sin(i / n * TAU) * (r - s * 0.78), i / n * TAU + Math.PI / 2, s);
  g.lineWidth = 0.035;
  g.beginPath();
  for (let i = 0; i <= 5; i++) g.lineTo(w / 2 + Math.cos(i * 2 / 5 * TAU - Math.PI / 2) * r * 0.42, h / 2 + Math.sin(i * 2 / 5 * TAU - Math.PI / 2) * r * 0.42);
  g.stroke();
}

// Two sheets each, the lower one first.
const SHEETS = {
  web: [
    (g, a) => { wash(g, a, 'rgba(226,230,238,.2)'); g.strokeStyle = 'rgba(28,30,38,.4)'; web(g, a, a.w / 2 + 0.04, a.h / 2 + 0.05, Math.max(a.w, a.h) / 2, 0.075); },
    (g, a) => {
      g.strokeStyle = 'rgba(246,248,255,.88)';
      web(g, { random: random(a.seed) }, a.w / 2, a.h / 2, Math.max(a.w, a.h) / 2, 0.055);
      g.strokeStyle = 'rgba(246,248,255,.5)';
      for (let i = a.shape === 'wall' ? 0 : 3; i--;) { const p = a.dot(); g.save(); g.beginPath(); g.arc(p.x, p.y, 1.1, 0, TAU); g.clip(); web(g, a, p.x, p.y, 0.8, 0.035); g.restore(); }
    },
  ],
  fire: [
    (g, a) => { wash(g, a, a.shape === 'wall' ? 'rgba(150,30,0,.3)' : 'rgba(150,30,0,.32)'); flames(g, a); },
    flames,
  ],
  fog: cloud('rgba(206,212,220,.34)', ['240,243,248', '196,203,214', '222,227,235'], 0.34),
  dark: cloud('rgba(6,4,14,.62)', ['0,0,0', '52,32,84', '10,6,22'], 0.4),
  poison: cloud('rgba(120,150,30,.28)', ['196,214,72', '110,146,34', '160,182,50'], 0.34),
  thorns: [(g, a) => { wash(g, a, 'rgba(40,58,20,.3)'); vines(g, a); }, vines],
  ice: [(g, a) => { wash(g, a, 'rgba(176,222,244,.38)'); crystals(g, a); }, (g, a) => { for (let i = a.count(2); i--;) { const p = a.dot(); puff(g, p.x, p.y, 0.3, '255,255,255', 0.8); } }],
  grease: [
    (g, a) => { wash(g, a, 'rgba(66,48,20,.5)'); for (let i = a.count(1.5); i--;) { const p = a.dot(); puff(g, p.x, p.y, between(a.random, 0.4, 0.9), '34,24,8', 0.5); } },
    (g, a) => {
      g.lineCap = 'round';
      for (let i = a.count(1.6); i--;) {
        const p = a.dot(), r = between(a.random, 0.1, 0.34), t = between(a.random, 2.6, 4);
        g.strokeStyle = `rgba(255,236,176,${between(a.random, 0.25, 0.7)})`;
        g.lineWidth = r * 0.3;
        g.beginPath();
        g.ellipse(p.x, p.y, r * 1.4, r, 0, t, t + 1.3);
        g.stroke();
      }
    },
  ],
  light: [
    (g, a) => { wash(g, a, 'rgba(214,228,255,.34)'); puff(g, a.w / 2, a.h / 2, Math.max(a.w, a.h) / 2, '255,255,255', 0.8); },
    (g, a) => { for (let i = a.count(4); i--;) { const p = a.dot(); puff(g, p.x, p.y, between(a.random, 0.05, 0.16), '255,255,255', 1); } },
  ],
  magic: [(g, a) => { wash(g, a, 'rgba(120,80,200,.24)'); puff(g, a.w / 2, a.h / 2, Math.max(a.w, a.h) / 2, '150,110,230', 0.3); }, runes],
};

// The same numbers every time, so every window draws the same picture.
function random(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const painted = new Map(); // → [canvas, canvas], to copy from

// The two sheets of a look for a shape w × h squares big, as elements to put in it.
export function paintSpell(look, shape, w, h) {
  const key = [look, shape, w.toFixed(1), h.toFixed(1)].join();
  if (!painted.has(key)) {
    if (painted.size > 24) painted.clear();
    painted.set(key, SHEETS[look].map((draw, i) => {
      const scale = Math.min(CELL, LONGEST / Math.max(w, h)), canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const g = canvas.getContext('2d'), rnd = random(9973 * (i + 1));
      g.scale(scale, scale);
      const dot = () => {
        if (shape !== 'circle') return { x: rnd() * w, y: shape === 'wall' ? h * (0.5 + (rnd() + rnd() - 1) * 0.42) : rnd() * h };
        const turn = rnd() * TAU, d = Math.sqrt(rnd()) * w / 2;
        return { x: w / 2 + Math.cos(turn) * d, y: h / 2 + Math.sin(turn) * d };
      };
      draw(g, { w, h, shape, random: rnd, dot, seed: 9973, count: n => Math.min(900, Math.ceil(n * w * h)) });
      return canvas;
    }));
  }
  return painted.get(key).map(from => {
    const canvas = document.createElement('canvas');
    canvas.width = from.width;
    canvas.height = from.height;
    canvas.getContext('2d').drawImage(from, 0, 0);
    return canvas;
  });
}
