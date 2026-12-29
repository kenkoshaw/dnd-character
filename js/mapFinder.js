// Finds a printed grid, and black walls, on a map picture by plain arithmetic on
// its pixels. Pure: no DOM, no Firebase. What it is sure of is shown to the DM to
// keep, adjust or undo (js/tools/calibrate.js).
// It needs straight, square grids turned by no more than a degree, and walls that
// are black (solid or hatched) on a light floor and run along grid lines.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// { data (RGBA), width, height }, as a canvas gives them → the brightness of each pixel.
export function toGray({ data, width: w, height: h }) {
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return { g, w, h };
}

const turned = ({ g, w, h }) => {
  const t = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[x * h + y] = g[y * w + x];
  return { g: t, w: h, h: w };
};

// ---- grid ----

// For each column: how much of it looks like a thin straight line running down.
// A line's strength is capped, so one black wall counts no more than a faint grid line.
const RUN = 5; // px each way: a line must go on for about this long
const CAP = 12;
function lineProfile({ g, w, h }, sign, x0 = 0, x1 = w, y0 = 0, y1 = h) {
  const out = new Float32Array(w);
  const col = new Float32Array(h + 1);
  const d = 3;
  for (let x = Math.max(d, x0); x < Math.min(w - d, x1); x++) {
    col[y0] = 0;
    for (let y = y0; y < y1; y++) {
      const i = y * w + x, c = g[i] * sign;
      const v = Math.min(g[i - d] * sign, g[i + d] * sign) - c;
      col[y + 1] = col[y] + clamp(v, -CAP, CAP);
    }
    let sum = 0;
    for (let y = y0 + RUN; y < y1 - RUN; y++) sum += Math.max(0, (col[y + RUN + 1] - col[y - RUN]) / (2 * RUN + 1) - 1.5);
    out[x] = sum / (y1 - y0);
  }
  return out;
}

// Takes the slow swell out of a profile and scales it, so that it reads as "peaks over noise".
function flatten(p) {
  const n = p.length, win = 40, cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + p[i];
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - win), b = Math.min(n, i + win + 1);
    q[i] = p[i] - (cum[b] - cum[a]) / (b - a);
  }
  const s = new Float32Array(n);
  let sd = 0;
  for (let i = 1; i < n - 1; i++) { s[i] = (q[i - 1] + 2 * q[i] + q[i + 1]) / 4; sd += s[i] ** 2; }
  sd = Math.sqrt(sd / n) || 1;
  for (let i = 0; i < n; i++) s[i] /= sd;
  return s;
}

// The best place for evenly spaced lines `size` apart: how far they stand out
// of the noise. A size twice or half the true one scores about 0.7 of it.
function comb(p, size) {
  const n = p.length;
  let best = -1, off = 0;
  for (let o = 0; o < size; o++) {
    let sum = 0, k = 0;
    for (let x = o; x < n; x += size) { sum += p[Math.round(x)] || 0; k++; }
    const z = sum / Math.sqrt(k);
    if (z > best) { best = z; off = o; }
  }
  return { z: best, off };
}

// Straight-line fit through the peaks near each expected line → sub-pixel size and offset.
function refine(p, size, off) {
  let S = 0, Sk = 0, Skk = 0, Sx = 0, Skx = 0, hits = 0, lines = 0;
  const r = Math.max(2, Math.round(size * 0.08));
  for (let k = 0; off + k * size < p.length; k++) {
    const c = Math.round(off + k * size);
    let at = -1, top = 0.6;
    for (let x = Math.max(1, c - r); x <= Math.min(p.length - 2, c + r); x++) if (p[x] > top) { top = p[x]; at = x; }
    lines++;
    if (at < 0) continue;
    hits++;
    const a = p[at - 1], b = p[at], e = p[at + 1], bend = a - 2 * b + e;
    const x = at + (bend ? clamp((a - e) / (2 * bend), -0.5, 0.5) : 0);
    S += top; Sk += top * k; Skk += top * k * k; Sx += top * x; Skx += top * k * x;
  }
  const det = S * Skk - Sk * Sk;
  if (hits < 3 || !det) return { size, off, hits, lines };
  const s = (S * Skx - Sk * Sx) / det;
  return { size: s, off: (Sx - s * Sk) / S, hits, lines };
}

const TOP = 3;
const capped = v => clamp(v, -TOP, TOP);
const mod = (a, m) => ((a % m) + m) % m;

// → { cellPx, offX, offY, sure, clear }.
// Clear: how much of the best possible the lines stand out in the weaker direction (0 to 1).
// Sure: enough of it, or a little less of it over many lines. Set on about 100 pieces of
// maps: right answers had 0.53 to 1; all but one of those without a grid fell short.
const isSure = (part, z) => part >= 0.63 || (part >= 0.52 && z >= 7.5);
export function detectGrid(gray, { minCell = 14 } = {}) {
  const { w, h } = gray, t = turned(gray);
  let best = null;
  for (const sign of [1, -1]) { // lines darker than the floor, then lighter
    const px = flatten(lineProfile(gray, sign)), py = flatten(lineProfile(t, sign));
    const cx = px.map(capped), cy = py.map(capped); // no single line may decide it
    const step = 1 + 0.5 / Math.max(w, h);
    for (let s = minCell; s <= Math.min(w, h) / 4; s *= step) {
      const a = comb(cx, s), b = comb(cy, s);
      const score = Math.min(a.z, b.z) * 0.5 + (a.z + b.z) * 0.25; // both ways must agree
      if (!best || score > best.score) best = { score, s, a, b, px, py, sign };
    }
  }
  const x = refine(best.px, best.s, best.a.off), y = refine(best.py, best.s, best.b.off);
  const cellPx = (x.size * x.hits + y.size * y.hits) / (x.hits + y.hits);
  // one size for both ways: keep the middle line of each where it was found
  const keep = (r, len) => { const k = Math.round((len / 2 - r.off) / r.size); return mod(r.off + 0.5 + k * r.size - k * cellPx, cellPx); }; // + 0.5: from a pixel's number to its middle
  const part = (z, len) => z / (TOP * Math.sqrt(len / best.s));
  const least = Math.min(part(best.a.z, w), part(best.b.z, h));
  return { cellPx, offX: keep(x, w), offY: keep(y, h), sure: isSure(least, best.score), clear: least };
}

const part = ({ g, w }, x0, y0, W, H) => {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) out.set(g.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + W), y * W);
  return { g: out, w: W, h: H };
};

// Two floors on one sheet are often drawn on grids that don't meet. True when the halves of
// the picture disagree by more than an eighth of a square: such a sheet needs a room for each.
export function gridsDisagree(gray) {
  const { w, h } = gray, W = w >> 1, H = h >> 1;
  return [[[0, 0, W, h], [W, 0, W, h]], [[0, 0, w, H], [0, H, w, H]]].some(pair => {
    const [a, b] = pair.map(([x, y, pw, ph]) => {
      const d = detectGrid(part(gray, x, y, pw, ph));
      if (d.clear < 0.35) return null; // both halves having squares of one size is proof as well
      const near = (o, start, len) => { const k = Math.round((len / 2 - o) / d.cellPx); return start + o + k * d.cellPx; };
      return { s: d.cellPx, x: near(d.offX, x, pw), y: near(d.offY, y, ph) }; // a crossing in the middle of this half
    });
    if (!a || !b || Math.abs(a.s / b.s - 1) > 0.02) return false;
    const { s } = a;
    const apart = v => { const m = mod(v, s); return Math.min(m, s - m) / s; };
    return apart(a.x - b.x) > 0.125 || apart(a.y - b.y) > 0.125;
  });
}

// ---- walls ----

// The picture at another size (each new pixel is the average, or a blend, of the old ones).
function resize({ g, w, h }, f) {
  const W = Math.round(w * f), H = Math.round(h * f), out = new Float32Array(W * H);
  const n = Math.max(1, Math.ceil(1 / f));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = clamp((x + (i + 0.5) / n) / f - 0.5, 0, w - 1), v = clamp((y + (j + 0.5) / n) / f - 0.5, 0, h - 1);
      const x0 = u | 0, y0 = v | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), a = u - x0, b = v - y0;
      sum += (g[y0 * w + x0] * (1 - a) + g[y0 * w + x1] * a) * (1 - b) + (g[y1 * w + x0] * (1 - a) + g[y1 * w + x1] * a) * b;
    }
    out[y * W + x] = sum / (n * n);
  }
  return { g: out, w: W, h: H };
}

// Grows (on = 1) or shrinks (on = 0) the ink by a box from -lo to +hi px, each way.
function spread(m, w, h, [xlo, xhi], [ylo, yhi], on) {
  const pass = (src, len, count, step, next, lo, hi) => {
    const out = new Uint8Array(src.length);
    for (let c = 0; c < count; c++) {
      let n = 0;
      const at = i => (i < 0 || i >= len ? 0 : src[c * next + i * step] === on ? 1 : 0);
      for (let i = -lo; i < hi; i++) n += at(i);
      for (let i = 0; i < len; i++) { n += at(i + hi); out[c * next + i * step] = n ? on : 1 - on; n -= at(i - lo); }
    }
    return out;
  };
  return pass(pass(m, w, h, 1, w, xlo, xhi), h, w, w, 1, ylo, yhi);
}
// Fills gaps of up to 2r px.
const close = (m, w, h, r) => spread(spread(m, w, h, [r, r], [r, r], 1), w, h, [r, r], [r, r], 0);
// Keeps only ink that a solid bar of this size fits into.
function barsOf(m, w, h, along, thick, kind) {
  const sx = kind === 'h' ? along : thick, sy = kind === 'h' ? thick : along;
  const x = [sx >> 1, sx - 1 - (sx >> 1)], y = [sy >> 1, sy - 1 - (sy >> 1)];
  return spread(spread(m, w, h, x, y, 0), w, h, [x[1], x[0]], [y[1], y[0]], 1);
}

const CELL = 40; // walls are looked for with squares this large, so that every size below holds for any picture

const STROKE = 3.7; // px: a single line thinner than this (a tenth of a square) is furniture, not a wall
const REACH = 13; // px: a wall's middle may be this far (a third of a square) from the grid line it belongs to

// Looks along every side of every square for something drawn there. `mask` = { h, v }: the ink
// that counts for each direction. → Map key → { cover, wide }: how much of the side has it, and
// how thick it is (px, soft edges counted in part).
function linesOf(mask, dark, w, h, G) {
  const cols = Math.ceil((w - G.offX) / CELL), rows = Math.ceil((h - G.offY) / CELL), found = new Map();
  const get = (m, x, y) => (x >= 0 && y >= 0 && x < w && y < h ? m[(y | 0) * w + (x | 0)] : 0);
  for (const kind of ['h', 'v']) for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const X = G.offX + c * CELL, Y = G.offY + r * CELL;
    const at = kind === 'h' ? (m, t, u) => get(m, X + t, Y + u) : (m, t, u) => get(m, X + u, Y + t);
    const runs = []; // every run of ink across the line, at 30 places along it: [place, middle, thickness]
    for (let t = 5; t < 35; t++) for (let u = -REACH - 11; u <= REACH + 11; u++) {
      if (!at(mask[kind], t, u)) continue;
      const from = u;
      while (u < REACH + 11 && at(mask[kind], t, u + 1)) u++;
      const mid = (from + u) / 2;
      if (Math.abs(mid) > REACH) continue;
      let wide = 0;
      for (let v = from - 2; v <= u + 2; v++) wide += v >= from + 1 && v < u ? 1 : at(dark, t, v);
      runs.push([t, mid, wide]);
    }
    // The straight line that most of them lie on; of two as good, the thicker.
    let best = null;
    for (let u = -REACH; u <= REACH; u++) {
      const near = runs.filter(r => Math.abs(r[1] - u) <= 2.5), cover = new Set(near.map(r => r[0])).size / 30;
      if (cover < 0.7) continue;
      const wide = near.map(r => r[2]).sort((p, q) => p - q)[near.length >> 1];
      if (!best || cover * Math.min(wide, 6) > best.cover * Math.min(best.wide, 6)) best = { cover, wide };
    }
    if (best) found.set(`${kind}_${c}_${r}`, best);
  }
  return found;
}

// Sides where open floor meets a square that is black all over: maps drawn as white rooms in black rock.
function rockSides(ink, w, h, G) {
  const cols = Math.floor((w - G.offX) / CELL), rows = Math.floor((h - G.offY) / CELL), found = [];
  const fill = (c, r) => {
    let n = 0, all = 0;
    for (let j = 4; j < 37; j += 4) for (let i = 4; i < 37; i += 4) {
      const x = (G.offX + c * CELL + i) | 0, y = (G.offY + r * CELL + j) | 0;
      if (x >= 0 && y >= 0 && x < w && y < h) { all++; n += ink[y * w + x]; }
    }
    return all ? n / all : 0;
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const me = fill(c, r);
    for (const [k, o] of [[`h_${c}_${r}`, fill(c, r - 1)], [`v_${c}_${r}`, fill(c - 1, r)]]) {
      if (Math.max(me, o) > 0.95 && Math.min(me, o) < 0.4) found.push(k);
    }
  }
  return found;
}

const ends = k => { const [t, c, r] = k.split('_'); return t === 'h' ? [`${c},${r}`, `${+c + 1},${r}`] : [`${c},${r}`, `${c},${+r + 1}`]; };

// Pillars, crates and hatched rock leave short bits. A wall belongs to a group of `least` sides
// (doors join groups), and a single side that sticks out of a wall into nothing is not one.
// Nothing at all when no group makes up even a small room: trees and rocks do that.
const ROOM = 12;
function dropBits(found, doors, least) {
  const all = new Set([...found, ...doors]), by = new Map(), seen = new Set(), keep = new Set();
  let most = 0;
  for (const k of all) for (const e of ends(k)) by.set(e, [...(by.get(e) || []), k]);
  for (const k of all) {
    if (seen.has(k)) continue;
    const group = [k]; seen.add(k);
    for (let i = 0; i < group.length; i++) for (const e of ends(group[i])) for (const o of by.get(e)) if (!seen.has(o)) { seen.add(o); group.push(o); }
    most = Math.max(most, group.length);
    if (group.length < least) continue;
    for (const x of group) {
      const [a, b] = ends(x).map(e => by.get(e).filter(o => o !== x));
      const joined = a.length ? a : b;
      if ((a.length && b.length) || joined.some(o => o[0] === x[0])) if (found.has(x)) keep.add(x);
    }
  }
  return most < ROOM ? new Set() : keep;
}

// Doors and windows: a gap of up to 6 sides in a straight wall, with something drawn across all of it.
// A gap with nothing drawn is an open passage and is left alone.
function openings(walls, drawn) {
  const out = new Set();
  for (const k of walls) {
    const [t, c, r] = k.split('_');
    const step = n => (t === 'h' ? `h_${+c + n}_${r}` : `v_${c}_${+r + n}`);
    if (walls.has(step(1))) continue;
    for (let n = 1; n <= 7; n++) {
      if (walls.has(step(n))) { for (let i = 1; i < n; i++) out.add(step(i)); break; }
      if (!drawn.has(step(n))) break;
    }
  }
  return out;
}

// → { walls: Set of edge keys (walls.js), openings: Set of keys, the doors and windows in them }.
// Both empty on a dark picture, where black walls don't stand out, and on tiny squares.
export function detectWalls(gray, grid) {
  const none = { walls: new Set(), openings: new Set() }, f = CELL / grid.cellPx;
  if (!(f > 0) || gray.w * gray.h * f * f > 12e6) return none;
  const { g, w, h } = resize(gray, f);
  const paper = Float32Array.from(g).sort()[Math.floor(g.length * 0.8)];
  if (paper < 130) return none;
  const ink = new Uint8Array(w * h), dark = new Float32Array(w * h);
  for (let i = 0; i < ink.length; i++) { ink[i] = g[i] < paper * 0.45 ? 1 : 0; dark[i] = clamp((paper * 0.9 - g[i]) / (paper * 0.8), 0, 1); }
  const G = { offX: grid.offX * f, offY: grid.offY * f };
  const bars = (m, along, thick) => ({ h: barsOf(m, w, h, along, thick, 'h'), v: barsOf(m, w, h, along, thick, 'v') });
  // One solid thick line, or two lines with hatching between them (closed up first).
  const solid = linesOf(bars(ink, 12, 2), dark, w, h, G);
  const banded = linesOf(bars(close(ink, w, h, 3), 24, 8), dark, w, h, G);
  const found = new Map();
  for (const [k, l] of solid) if (l.wide >= STROKE && l.wide <= 20) found.set(k, l);
  for (const [k, l] of banded) if (l.wide <= 20) found.set(k, l);
  for (const k of rockSides(ink, w, h, G)) found.set(k, { cover: 1, wide: CELL });
  const sides = new Set(found.keys());
  const walls = dropBits(sides, openings(sides, solid), 4);
  const doors = openings(walls, solid);
  const onMap = keys => new Set([...keys].filter(k => {
    const [t, c, r] = k.split('_'), x = G.offX + (+c + (t === 'h') / 2) * CELL, y = G.offY + (+r + (t === 'v') / 2) * CELL;
    return x > 0 && y > 0 && x < w && y < h;
  }));
  return { walls: onMap(walls), openings: onMap(doors) };
}
