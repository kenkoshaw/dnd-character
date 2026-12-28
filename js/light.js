// Where light gets to before the walls stop it. Pure: no DOM, no Firebase.
// Spaces as in geometry.js; walls: a Set of edge keys (walls.js).
import { parseEdgeKey } from './walls.js';
import { cellOf, cellKey, cellRect } from './geometry.js';

const EPS = 1e-6;
const TURN = 1e-5; // radians to either side of a corner: past it, and against the wall before it

// The walls within reach, as long straight pieces, and the corners along them.
// All relative to the light. A piece: {across: true for one that runs left to right, at, from, to}.
function wallsNear(p, reach, walls, grid) {
  const lines = new Map(), corners = new Map();
  const corner = (x, y) => { if (Math.abs(x) <= reach && Math.abs(y) <= reach) corners.set(`${x.toFixed(2)},${y.toFixed(2)}`, [x, y]); };
  for (const key of walls) {
    const e = parseEdgeKey(key);
    if (!e) continue;
    const across = e.kind === 'h', s = grid.cellPx;
    const x = grid.offX + e.col * s - p.x, y = grid.offY + e.row * s - p.y;
    const at = across ? y : x, from = across ? x : y;
    if (Math.abs(at) > reach || from > reach || from + s < -reach) continue;
    corner(x, y);
    if (across) corner(x + s, y); else corner(x, y + s);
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
