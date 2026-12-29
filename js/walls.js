// Walls, the map edge and ray casting. Pure: no DOM, no Firebase.
// Spaces as in geometry.js: world px, grid = { cellPx, offX, offY }.
// A wall is one grid-line edge, stored as maps/<mapId>/walls/<key>: true, or
// 'window' for one that lets light through and is a wall in every other way.
//   h_<col>_<row>  top edge of cell (col,row): corner (col,row) → (col+1,row)
//   v_<col>_<row>  left edge of cell (col,row): corner (col,row) → (col,row+1)
// Corner (col,row) is at world (offX + col·cellPx, offY + row·cellPx).
// `walls` arguments are a Set of those keys. A cell is {col, row}; a point {x, y}.
import { cellOf, cellKey } from './geometry.js';

const EPS = 1e-6; // px: float slack so "touching" survives rounding
const TIE = 1e-9; // ray parameter: stops this close together are a tie (earlier kind wins)
const KEY_RE = /^([hv])_(-?\d+)_(-?\d+)$/;

export const WINDOW = 'window';
// Stored walls → Sets of edge keys: all of them, the windows, and those that stop light.
export function readWalls(stored) {
  const walls = new Set(Object.keys(stored || {}));
  const windows = new Set([...walls].filter(k => stored[k] === WINDOW));
  return { walls, windows, darkWalls: new Set([...walls].filter(k => !windows.has(k))) };
}

export const edgeKey = (kind, col, row) => `${kind}_${col}_${row}`;

// 'h_3_-1' → {kind:'h', col:3, row:-1}; null for anything else.
export function parseEdgeKey(key) {
  const m = KEY_RE.exec(key);
  return m ? { kind: m[1], col: Number(m[2]), row: Number(m[3]) } : null;
}

// World position of a grid corner {col, row}.
export function cornerPoint(corner, grid) {
  return { x: grid.offX + corner.col * grid.cellPx, y: grid.offY + corner.row * grid.cellPx };
}

// The grid corner nearest a world point → {col, row}.
export function snapCorner(x, y, grid) {
  // + 0 turns -0 into 0, so corners compare cleanly
  return {
    col: Math.round((x - grid.offX) / grid.cellPx) + 0,
    row: Math.round((y - grid.offY) / grid.cellPx) + 0,
  };
}

// The edge of a square nearest a world point → its key: the side of the
// point's square it is closest to (a tie goes to the wall running across).
export function nearestEdge(x, y, grid) {
  const fx = (x - grid.offX) / grid.cellPx, fy = (y - grid.offY) / grid.cellPx;
  const col = Math.round(fx), row = Math.round(fy); // nearest grid lines
  return Math.abs(fy - row) <= Math.abs(fx - col)
    ? edgeKey('h', Math.floor(fx), row)
    : edgeKey('v', col, Math.floor(fy));
}

// Edge keys of a straight run between two corners, in either direction.
// Not a straight run (diagonal) or zero length → [].
export function wallKeysBetween(a, b) {
  const keys = [];
  if (a.row === b.row && a.col !== b.col) {
    for (let c = Math.min(a.col, b.col); c < Math.max(a.col, b.col); c++) keys.push(edgeKey('h', c, a.row));
  } else if (a.col === b.col && a.row !== b.row) {
    for (let r = Math.min(a.row, b.row); r < Math.max(a.row, b.row); r++) keys.push(edgeKey('v', a.col, r));
  }
  return keys;
}

// World end points of an edge → {x1, y1, x2, y2}; null for a malformed key.
export function edgeSegment(key, grid) {
  const e = parseEdgeKey(key);
  if (!e) return null;
  const a = cornerPoint(e, grid);
  const b = cornerPoint(e.kind === 'h' ? { col: e.col + 1, row: e.row } : { col: e.col, row: e.row + 1 }, grid);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

export function sameKeys(a, b) {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}

// ---- segment vs edge ----

// First contact (0..1 along p1→p2) of a segment with an axis-aligned edge, or
// null. Coordinates are split per axis: u runs across the edge's line, v along
// it. The edge lies at u = fixed, v from lo to hi. Touching counts as contact.
function axisHit(u1, v1, u2, v2, fixed, lo, hi) {
  const du = u2 - u1;
  if (Math.abs(du) <= EPS) { // parallel to the edge's line: contact only on that line
    if (Math.abs(u1 - fixed) > EPS && Math.abs(u2 - fixed) > EPS) return null;
    const dv = v2 - v1;
    if (Math.max(v1, v2) < lo - EPS || Math.min(v1, v2) > hi + EPS) return null;
    if (Math.abs(dv) <= EPS) return 0;
    const first = dv > 0 ? Math.max(v1, lo) : Math.min(v1, hi);
    return Math.min(1, Math.max(0, (first - v1) / dv));
  }
  if (fixed < Math.min(u1, u2) - EPS || fixed > Math.max(u1, u2) + EPS) return null;
  const t = Math.min(1, Math.max(0, (fixed - u1) / du));
  const v = v1 + t * (v2 - v1);
  return v >= lo - EPS && v <= hi + EPS ? t : null;
}

// The same for a wall edge by its key.
export function edgeHit(key, p1, p2, grid) {
  const e = parseEdgeKey(key);
  if (!e) return null;
  const s = grid.cellPx;
  if (e.kind === 'h') {
    const x0 = grid.offX + e.col * s;
    return axisHit(p1.y, p1.x, p2.y, p2.x, grid.offY + e.row * s, x0, x0 + s);
  }
  const y0 = grid.offY + e.row * s;
  return axisHit(p1.x, p1.y, p2.x, p2.y, grid.offX + e.col * s, y0, y0 + s);
}

// Calls visit(key) for the walls that can touch the segment's bounding box
// (a few lookups for a short step); stops and returns true when visit does.
// Picks the cheaper way round: look up the box's edges, or walk the whole set.
function scanEdges(p1, p2, walls, grid, visit) {
  if (!walls || !walls.size) return false;
  const { cellPx: s, offX, offY } = grid;
  const c0 = Math.floor((Math.min(p1.x, p2.x) - offX) / s) - 1;
  const c1 = Math.ceil((Math.max(p1.x, p2.x) - offX) / s);
  const r0 = Math.floor((Math.min(p1.y, p2.y) - offY) / s) - 1;
  const r1 = Math.ceil((Math.max(p1.y, p2.y) - offY) / s);
  if (walls.size <= (c1 - c0 + 1) * (r1 - r0 + 1) * 2) {
    for (const k of walls) if (visit(k)) return true;
    return false;
  }
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const h = edgeKey('h', c, r), v = edgeKey('v', c, r);
      if ((walls.has(h) && visit(h)) || (walls.has(v) && visit(v))) return true;
    }
  }
  return false;
}

// Does the segment p1→p2 cross or touch any wall edge? Only edges in the
// segment's bounding box are looked at. This is the drag hot path (called on
// every pointer step) and what attack aiming asks for a clear line.
//   p1, p2 {x, y}  world px
//   walls  Set of edge keys (may be empty or missing → false)
//   grid   {cellPx, offX, offY}
// Touching counts: ending on a wall, passing exactly through a wall's end
// point, or running along a wall's line over its length all block.
export function segmentBlocked(p1, p2, walls, grid) {
  return scanEdges(p1, p2, walls, grid, k => edgeHit(k, p1, p2, grid) !== null);
}

// ---- a token's body ----

// A wall may overlap a token by this much of the token's width.
const OVERLAP = 0.05;
// How close a token's centre may come to a wall. width: the token's, world px.
export const wallClearance = width => width * (0.5 - OVERLAP);

const pointSegDist = (p, x1, y1, x2, y2) => {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - x1 - t * dx, p.y - y1 - t * dy);
};

// Does moving a token's centre p1→p2 push it into a wall: closer than
// `clearance` AND closer than it started? So a token that already overlaps a
// wall (a big one, or a wall drawn over it) can still move along it or away.
// It never crosses one.
export function bodyBlocked(p1, p2, clearance, walls, grid) {
  const lo = { x: Math.min(p1.x, p2.x) - clearance, y: Math.min(p1.y, p2.y) - clearance };
  const hi = { x: Math.max(p1.x, p2.x) + clearance, y: Math.max(p1.y, p2.y) + clearance };
  const near = [];
  scanEdges(lo, hi, walls, grid, k => {
    const s = edgeSegment(k, grid);
    if (s) near.push([k, s, pointSegDist(p1, s.x1, s.y1, s.x2, s.y2)]);
    return false;
  });
  // How close the centre may come: a long wall is many edges, so the start's
  // distance is to the nearest of them all.
  const limit = near.reduce((min, [, , d]) => Math.min(min, d), clearance);
  return near.some(([k, s, fromStart]) => {
    if (edgeHit(k, p1, p2, grid) !== null && fromStart > EPS) return true;
    return Math.min(
      pointSegDist(p2, s.x1, s.y1, s.x2, s.y2),
      pointSegDist({ x: s.x1, y: s.y1 }, p1.x, p1.y, p2.x, p2.y),
      pointSegDist({ x: s.x2, y: s.y2 }, p1.x, p1.y, p2.x, p2.y)) < limit - EPS;
  });
}

// The furthest a token's centre gets on the straight line p→q before the walls
// stop it.
export function advanceTo(p, q, clearance, walls, grid) {
  if (!bodyBlocked(p, q, clearance, walls, grid)) return q;
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2;
    const m = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    if (bodyBlocked(p, m, clearance, walls, grid)) hi = t; else lo = t;
  }
  return { x: p.x + (q.x - p.x) * lo, y: p.y + (q.y - p.y) * lo };
}

// The furthest a token's centre gets on the straight line p→q through open
// squares only, stopping just inside the last one. In a square that is not
// open itself it stays put.
function advanceOpen(p, q, grid, isOpen) {
  const c = cellOf(p.x, p.y, grid);
  if (!isOpen(c.col, c.row)) return p;
  const hit = firstClosedT(p, q, grid, isOpen, 1, true);
  if (hit === Infinity) return q;
  const t = Math.max(0, hit - grid.cellPx / 100 / Math.hypot(q.x - p.x, q.y - p.y));
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

// Where a dragged token gets to on its way from `from` to `to`: as far as the
// walls let it, then sliding along them, across and then down.
// isOpen(col, row) → boolean, optional: squares that are not open stop it as
// walls do, however fast the drag (fog, for players). mapSize {w, h}, optional:
// the map ends there, exactly as at fog, so that nobody can tell the two apart.
export function slideTo(from, to, clearance, walls, grid, isOpen = null, mapSize = null) {
  if (mapSize) {
    const { w, h } = mapSize, open = isOpen;
    to = ontoPicture(to, grid, mapSize);
    // One the DM drags may stand off the map (its grid was changed): it can come back.
    if (open || insideMap(from.x, from.y, grid, w, h)) isOpen = (col, row) => cellInMap(col, row, grid, w, h) && (!open || open(col, row));
  }
  const step = (p, q) => advanceTo(p, isOpen ? advanceOpen(p, q, grid, isOpen) : q, clearance, walls, grid);
  let at = step(from, to);
  at = step(at, { x: to.x, y: at.y });
  return step(at, { x: at.x, y: to.y });
}

// ---- the map edge ----

// Is this square on the map? Its centre must lie inside the picture
// (0 ≤ x < mapW, 0 ≤ y < mapH), so a square half hanging off the edge counts.
export function cellInMap(col, row, grid, mapW, mapH) {
  const cx = grid.offX + (col + 0.5) * grid.cellPx;
  const cy = grid.offY + (row + 0.5) * grid.cellPx;
  return cx >= 0 && cx < mapW && cy >= 0 && cy < mapH;
}

// Most squares the map can hold (an upper bound: a partly hanging square on
// each axis counts). Size reachable's maxCells from it.
export function mapCellCount(grid, mapW, mapH) {
  return (Math.ceil(mapW / grid.cellPx) + 1) * (Math.ceil(mapH / grid.cellPx) + 1);
}

// Is this point on the map: the centre of the point's square lies inside the
// picture (mapW × mapH world px).
export function insideMap(x, y, grid, mapW, mapH) {
  const c = cellOf(x, y, grid);
  return cellInMap(c.col, c.row, grid, mapW, mapH);
}

// The point on the picture nearest to p, a hair (as in advanceOpen) inside its edge.
const ontoPicture = (p, grid, { w, h }) => {
  const m = grid.cellPx / 100, axis = (v, len) => Math.min(Math.max(v, m), Math.max(m, len - m));
  return { x: axis(p.x, w), y: axis(p.y, h) };
};

// Where the line from → to leaves the picture; `to` when it doesn't.
export function cutToPicture(from, to, { w, h }) {
  let t = 1;
  for (const [a, b, len] of [[from.x, to.x, w], [from.y, to.y, h]]) {
    if (b > len && a <= len) t = Math.min(t, (len - a) / (b - a));
    if (b < 0 && a >= 0) t = Math.min(t, a / (a - b));
  }
  return t === 1 ? to : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

// ---- walking ----

// Can a token walk from one square to another? 4-neighbour search through
// open squares, never across a wall edge.
//   fromCell, toCell {col, row}   (the start square need not be open)
//   walls   Set of edge keys
//   isOpen  (col, row) → boolean  optional, default all open
//   inMap   (col, row) → boolean  optional bound of the search (use
//           cellInMap); without it the search stops after maxCells squares
//   maxCells  give-up size of the search, default 40000; callers with a
//           big map pass mapCellCount(...) plus a margin, or open ground
//           beyond the default wrongly reads as unreachable
// The target must itself be open and in the map. Same square → true.
export function reachable(fromCell, toCell, { walls, isOpen, inMap, maxCells = 40000 } = {}) {
  if (fromCell.col === toCell.col && fromCell.row === toCell.row) return true;
  const ok = (c, r) => (!inMap || inMap(c, r)) && (!isOpen || isOpen(c, r));
  if (!ok(toCell.col, toCell.row)) return false;
  const wall = (kind, c, r) => Boolean(walls && walls.has(edgeKey(kind, c, r)));
  const seen = new Set([cellKey(fromCell.col, fromCell.row)]);
  const queue = [fromCell];
  for (let i = 0; i < queue.length && seen.size <= maxCells; i++) {
    const { col, row } = queue[i];
    const next = [
      [col + 1, row, wall('v', col + 1, row)], [col - 1, row, wall('v', col, row)],
      [col, row + 1, wall('h', col, row + 1)], [col, row - 1, wall('h', col, row)],
    ];
    for (const [c, r, blocked] of next) {
      if (blocked) continue;
      const k = cellKey(c, r);
      if (seen.has(k) || !ok(c, r)) continue;
      if (c === toCell.col && r === toCell.row) return true;
      seen.add(k);
      queue.push({ col: c, row: r });
    }
  }
  return false;
}

// ---- ray casting ----

// First t (0..1) at which the segment enters a square that is not open,
// looking only up to `limit`; Infinity when none. The square holding `from`
// is the ray's own and is never checked. Grid traversal (Amanatides & Woo);
// passing exactly through a corner moves diagonally and ignores the two
// squares that only touch the corner point, unless `strict`: then one of them
// must be open.
function firstClosedT(from, to, grid, isOpen, limit, strict = false) {
  const s = grid.cellPx;
  const gx = (from.x - grid.offX) / s, gy = (from.y - grid.offY) / s;
  const dgx = (to.x - from.x) / s, dgy = (to.y - from.y) / s;
  let col = Math.floor(gx), row = Math.floor(gy);
  const stepC = dgx > 0 ? 1 : -1, stepR = dgy > 0 ? 1 : -1;
  const dtx = dgx === 0 ? Infinity : Math.abs(1 / dgx);
  const dty = dgy === 0 ? Infinity : Math.abs(1 / dgy);
  let tx = dgx === 0 ? Infinity : ((dgx > 0 ? col + 1 : col) - gx) / dgx;
  let ty = dgy === 0 ? Infinity : ((dgy > 0 ? row + 1 : row) - gy) / dgy;
  const end = Math.min(1, limit);
  for (;;) {
    const t = Math.min(tx, ty);
    if (t > end) return Infinity;
    if (Math.abs(tx - ty) <= 1e-12) {
      if (strict && !isOpen(col + stepC, row) && !isOpen(col, row + stepR)) return t;
      col += stepC; row += stepR; tx += dtx; ty += dty;
    } else if (tx < ty) { col += stepC; tx += dtx; }
    else { row += stepR; ty += dty; }
    if (!isOpen(col, row)) return t;
  }
}

// First t (0..1) at which the segment enters a circle; Infinity when it
// does not. A circle that already contains `from` is ignored.
function circleEntryT(from, to, c) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const fx = from.x - c.x, fy = from.y - c.y;
  const cc = fx * fx + fy * fy - c.r * c.r;
  if (cc <= 0) return Infinity;
  const a = dx * dx + dy * dy;
  if (a === 0) return Infinity;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : Infinity;
}

// Where does a shot from `from` toward `to` stop? Walks the segment and
// stops at whichever comes first: a wall edge, the first square that is not
// open, or the nearest target circle. Ties go wall, then fog, then target.
//   from, to  {x, y}  world px; `to` is the furthest the shot can reach
//             (the caller clamps it to the attack's range)
//   walls     Set of edge keys, optional
//   grid      {cellPx, offX, offY}
//   isOpen    (col, row) → boolean, optional (default: every square open).
//             Players pass "is this square revealed"; the DM's monsters omit
//             it, so fog never stops them. The square holding `from` is not
//             checked.
//   targets   [{id, x, y, r}] circles in world px (r = token radius), optional.
//             Leave the shooter out; a circle containing `from` is ignored.
// → { end: {x, y}, hitId: id | null, stoppedBy: 'wall'|'fog'|'target'|'range' }
//   end is the contact point (the wall, the border of the first hidden
//   square, or where the shot enters the target's circle); with 'range' it
//   is `to`, and hitId is null unless stoppedBy is 'target'.
export function castRay(from, to, { walls, grid, isOpen, targets = [] } = {}) {
  let t = Infinity, stoppedBy = 'range', hitId = null;
  scanEdges(from, to, walls, grid, k => {
    const h = edgeHit(k, from, to, grid);
    if (h !== null && h < t) { t = h; stoppedBy = 'wall'; }
    return false; // keep going: we want the nearest
  });
  if (isOpen) {
    const f = firstClosedT(from, to, grid, isOpen, t);
    if (f < t - TIE) { t = f; stoppedBy = 'fog'; }
  }
  for (const c of targets) {
    const h = circleEntryT(from, to, c);
    if (h < t - TIE) { t = h; stoppedBy = 'target'; hitId = c.id; }
  }
  const end = t === Infinity ? { x: to.x, y: to.y }
    : { x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) };
  return { end, hitId, stoppedBy };
}

// ---- the wall tool ----

// What a click or a pull changes in the walls → {<key>: true | 'window' | null}.
//   kind   true or WINDOW: what is being put up. A wall of the other kind turns into it
//   erase  take down whatever is there
//   click  one of this kind that is there already comes down
//   keep   Map or Set of keys no window goes into (portals)
export function wallChanges(keys, { walls, windows, kind = true, erase = false, click = false, keep = new Set() }) {
  const out = {};
  for (const k of keys) {
    const same = walls.has(k) && windows.has(k) === (kind === WINDOW);
    if (erase || (click && same)) { if (walls.has(k)) out[k] = null; }
    else if (!same && !(kind === WINDOW && keep.has(k))) out[k] = kind;
  }
  return out;
}

// Its press-hold-pull. The edge that was pressed is always part of the wall. Pulled
// along its own line, the wall grows that way from it; pulled across, it turns the
// corner at the end nearest the press and runs on that way.
//   start    the edge pressed; from: where on it; p: the pointer now (world points)
//   current  the way it ran so far, 'h' or 'v': it holds until the other one leads by
//            over a tenth of a square, so the wall doesn't flicker along the diagonal
// → { axis: 'h' | 'v', keys }
export function pullWall(start, from, p, grid, current = null) {
  const { kind, col, row } = parseEdgeKey(start), across = kind === 'h', s = grid.cellPx;
  const inGrid = q => ({ x: (q.x - grid.offX) / s, y: (q.y - grid.offY) / s });
  const to = inGrid(p), at = across ? col : row, line = across ? row : col;
  const along = across ? to.x : to.y, off = across ? to.y : to.x;
  const past = Math.max(0, at - along, along - at - 1), aside = Math.abs(off - line); // squares beyond its end, and away from its line
  const turned = current !== null && current !== kind;
  const turn = turned ? past <= aside + 0.1 : aside > past + 0.1;
  const corner = (a, l) => (across ? { col: a, row: l } : { col: l, row: a });
  if (!turn) {
    const lo = Math.min(at, Math.round(along)), hi = Math.max(at + 1, Math.round(along));
    return { axis: kind, keys: wallKeysBetween(corner(lo, line), corner(hi, line)) };
  }
  const pressed = inGrid(from), end = (across ? pressed.x : pressed.y) - at < 0.5 ? at : at + 1;
  return { axis: across ? 'v' : 'h', keys: [start, ...wallKeysBetween(corner(end, line), corner(end, Math.round(off)))] };
}
