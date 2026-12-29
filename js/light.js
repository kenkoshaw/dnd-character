// Where light gets to before the walls stop it. Pure: no DOM, no Firebase.
// Spaces as in geometry.js; walls: a Set of edge keys (walls.js).
import { parseEdgeKey, edgeSegment } from './walls.js';
import { cellOf, cellKey, cellRect } from './geometry.js';

const EPS = 1e-6;
const TURN = 1e-5; // radians to either side of a corner: past it, and against the wall before it

// Every torch goes through all the walls at each step of whoever carries it: read a key only once.
const edges = new Map(); // edge key → {kind, col, row} or null
function edgeOf(key) {
  if (!edges.has(key)) edges.set(key, parseEdgeKey(key));
  return edges.get(key);
}

// The walls within reach, as long straight pieces, and the corners along them.
// All relative to the light. A piece: {across: true for one that runs left to right, at, from, to}.
function wallsNear(p, reach, walls, grid) {
  const lines = new Map(), corners = new Map();
  const corner = (col, row, x, y) => { if (Math.abs(x) <= reach && Math.abs(y) <= reach) corners.set(col * 100003 + row, [x, y]); }; // each once
  for (const key of walls) {
    const e = edgeOf(key);
    if (!e) continue;
    const across = e.kind === 'h', s = grid.cellPx;
    const x = grid.offX + e.col * s - p.x, y = grid.offY + e.row * s - p.y;
    const at = across ? y : x, from = across ? x : y;
    if (Math.abs(at) > reach || from > reach || from + s < -reach) continue;
    corner(e.col, e.row, x, y);
    if (across) corner(e.col + 1, e.row, x + s, y); else corner(e.col, e.row + 1, x, y + s);
    const line = `${e.kind}${across ? e.row : e.col}`;
    if (!lines.has(line)) lines.set(line, []);
    lines.get(line).push({ across, at, from, to: from + s });
  }
  const pieces = [];
  for (const line of lines.values()) {
    line.sort((a, b) => a.from - b.from);
    for (const e of line) {
      const last = pieces.at(-1);
      if (last && last.across === e.across && last.at === e.at && e.from <= last.to + EPS) last.to = e.to;
      else pieces.push({ ...e });
    }
  }
  return { pieces, corners: [...corners.values()] };
}

// What a light at p shines on, within a square of `reach` px to each side →
// the outline as [[x, y], …], relative to p and in turning order; null when no
// wall is within reach.
export function litOutline(p, reach, walls, grid) {
  if (!walls?.size || !(grid?.cellPx > 0)) return null;
  const { pieces, corners } = wallsNear(p, reach, walls, grid);
  if (!pieces.length) return null;
  const angles = [[-reach, -reach], [reach, -reach], [reach, reach], [-reach, reach]].map(([x, y]) => Math.atan2(y, x));
  for (const [x, y] of corners) { const a = Math.atan2(y, x); angles.push(a - TURN, a, a + TURN); }
  // Where a wall leaves the square, it has no corner of its own there.
  for (const w of pieces) for (const end of [-reach, reach]) {
    if (end < w.from || end > w.to) continue;
    const a = w.across ? Math.atan2(w.at, end) : Math.atan2(end, w.at);
    angles.push(a - TURN, a, a + TURN);
  }
  return angles.sort((a, b) => a - b).map(a => {
    const dx = Math.cos(a), dy = Math.sin(a);
    let far = reach / Math.max(Math.abs(dx), Math.abs(dy)); // the edge of the square
    for (const w of pieces) {
      const [to, along] = w.across ? [dy, dx] : [dx, dy];
      if (Math.abs(to) < 1e-12) continue; // looking along it: a line has no side to light
      const d = w.at / to;
      if (d <= EPS || d >= far) continue;
      const v = along * d;
      if (v >= w.from - EPS && v <= w.to + EPS) far = d;
    }
    return [dx * far, dy * far];
  });
}

// The shadows a window's frame casts in the light that comes through it, on the far
// side from the light: one square of window is [+], two beside each other [+|+]. The
// upright bars fall straight away from the light and widen; the crossbar lies parallel
// to the window, as far behind it as the light's distance and reach allow.
const POST = 0.05, BAR = 0.03; // of a square: the frame at each end, and half of a bar in the middle
const CROSS = 0.45, CROSS_MOST = 0.8; // how far the crossbar falls: of the way to the light's end, and at most, in distances from the light
// p, reach: as for litOutline; windows: a Set of edge keys
// → four-sided shapes [[x, y] × 4], relative to p, all turning the same way round
export function frameShadows(p, reach, windows, grid) {
  const out = [];
  for (const key of windows) {
    const s = edgeSegment(key, grid);
    if (!s) continue;
    const at = t => [s.x1 + (s.x2 - s.x1) * t - p.x, s.y1 + (s.y2 - s.y1) * t - p.y];
    const [a, b] = [at(0), at(1)], away = Math.abs(s.y1 === s.y2 ? a[1] : a[0]);
    const near = Math.hypot(...[0, 1].map(i => Math.max(0, Math.min(a[i], b[i]), -Math.max(a[i], b[i]))));
    if (near >= reach || away < grid.cellPx / 50) continue; // out of reach, or seen from its end
    const shape = (from, to, k1, k2) => {
      const [c, d] = [at(from), at(to)], quad = [[c, k1], [d, k1], [d, k2], [c, k2]].map(([[x, y], k]) => [x * k, y * k]);
      out.push(c[0] * d[1] - c[1] * d[0] > 0 ? quad : quad.reverse());
    };
    const end = 2 * reach / away; // surely past the edge of the light
    for (const [from, to] of [[0, POST], [0.5 - BAR, 0.5 + BAR], [1 - POST, 1]]) shape(from, to, 1, end);
    const k = 1 + Math.min(CROSS_MOST, (reach / away - 1) * CROSS), half = Math.min((k - 1) / 3, BAR * k * grid.cellPx / away);
    shape(0, 1, k - half, k + half);
  }
  return out;
}

// The placed torches that burn: not put out, and on a square without fog.
export const burning = (spots, revealed, grid) => spots.filter(s => {
  const c = cellOf(s.x, s.y, grid);
  return !s.off && revealed.has(cellKey(c.col, c.row));
});

// Where a torch goes for a pointer at p: right there, but a little way off the
// sides of its square, so that one put on a wall lights the pointer's side only.
export function torchSpot(p, grid) {
  const { col, row } = cellOf(p.x, p.y, grid), r = cellRect(col, row, grid), gap = r.w * 0.12;
  const keep = (v, from) => Math.round(Math.max(from + gap, Math.min(from + r.w - gap, v)));
  return { x: keep(p.x, r.x), y: keep(p.y, r.y) };
}
