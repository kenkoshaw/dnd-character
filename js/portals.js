// Portals: two pieces of wall that lead to each other, in one room or in two.
// Pure: no DOM, no Firebase. The writes are in portalOps.js.
//
// campaigns/<cid>/maps/<mapId>/portals/<edge key> = {pair, side, to, way, tint}
//   pair  the same on both ends: this is how one end finds the other, so the
//         keys may change with the grid
//   side  1: its open side is the square below or right of the edge, -1: above or left.
//         A token walks in from there and comes out there; the back is a plain wall
//   to    the room of the other end
//   way   'both' | 'in' (only leads away) | 'out' (only comes out here)
//   tint  the number of the pair's colour on the DM's map
// Its edge is a wall too (walls/<key>), so attacks, light and paths stop at it.
import { parseEdgeKey, edgeSegment, edgeHit, castRay, advanceTo, reachable, nearestEdge } from './walls.js';
import { cellOf, cellKey, squareCentre } from './geometry.js';

const WAYS = ['both', 'in', 'out'];
const PAST = 0.1; // of a square: how far behind the wall the pointer must be, so that sliding along it isn't walking in

// Stored portals → Map of key → {key, pair, side, to, way, tint}, without broken ones
// and those whose wall is gone.
export function cleanPortals(stored, walls) {
  const out = new Map();
  for (const [key, p] of Object.entries(stored || {})) {
    if (!parseEdgeKey(key) || !walls.has(key) || !p?.pair || !p.to) continue;
    out.set(key, { key, pair: String(p.pair), side: p.side === -1 ? -1 : 1, to: String(p.to), way: WAYS.includes(p.way) ? p.way : 'both', tint: Number.isInteger(p.tint) && p.tint >= 0 ? p.tint : 0 });
  }
  return out;
}

export const otherWay = way => ({ in: 'out', out: 'in' }[way] || 'both');

// The two records of a new pair. a, b: {mapId, key, side}
export const pairRecords = (pair, a, b, { way = 'both', tint = 0 } = {}) => [
  { pair, side: a.side, to: b.mapId, way, tint }, { pair, side: b.side, to: a.mapId, way: otherWay(way), tint },
];

// How far a point is in front of an edge's open side, world px (negative: behind it).
function inFront(key, side, p, grid) {
  const s = edgeSegment(key, grid);
  return (parseEdgeKey(key).kind === 'h' ? p.y - s.y1 : p.x - s.x1) * side;
}

// Which side of an edge a point is on: 1 below or right, -1 above or left.
export const sideAt = (key, p, grid) => (inFront(key, 1, p, grid) < 0 ? -1 : 1);

// The point `d` world px in front of the middle of an edge.
export function pointBefore(key, side, d, grid) {
  const s = edgeSegment(key, grid), x = (s.x1 + s.x2) / 2, y = (s.y1 + s.y2) / 2;
  return parseEdgeKey(key).kind === 'h' ? { x, y: y + side * d } : { x: x + side * d, y };
}

// Is a token at `at` right up against the open side of this portal?
function touches({ key, side }, at, clearance, grid) {
  const d = inFront(key, side, at, grid), mid = pointBefore(key, side, d, grid);
  return d > 0 && d <= clearance + grid.cellPx / 20 && Math.hypot(at.x - mid.x, at.y - mid.y) <= grid.cellPx / 2;
}

// The portal a token is let go against, or null: it touches it, and the pointer
// was pushing it on (`to`), though not as far as behind the wall.
export function portalPressed(at, to, { portals, clearance, grid }) {
  for (const p of portals?.values() ?? [])
    if (p.way !== 'out' && touches(p, at, clearance, grid) && inFront(p.key, p.side, to, grid) < clearance - PAST * grid.cellPx) return p;
  return null;
}

// The portal the DM means with a click on the map, for sending a character
// through: that of the wall clicked, or one whose open side the square is on.
export function portalNear(p, portals, grid) {
  const wall = portals.get(nearestEdge(p.x, p.y, grid));
  if (wall && wall.way !== 'out') return wall;
  const here = cellOf(p.x, p.y, grid);
  for (const portal of portals.values()) {
    const q = pointBefore(portal.key, portal.side, grid.cellPx / 2, grid), front = cellOf(q.x, q.y, grid);
    if (portal.way !== 'out' && front.col === here.col && front.row === here.row) return portal;
  }
  return null;
}

// The portal a token walks into when it is dragged from → to, or null: the
// first thing in its way, met from its open side, by a token that fits up to it.
//   at   where the walls let it get to (slideTo). Pressed up against the portal
//        with the pointer behind it, it goes in, wherever along the wall that points
export function portalEntered(from, to, { portals, walls, grid, clearance, isOpen = null, at = null }) {
  if (!portals?.size) return null;
  let ray = null;
  for (const p of portals.values()) {
    if (p.way === 'out') continue;
    if (inFront(p.key, p.side, from, grid) <= 0 || inFront(p.key, p.side, to, grid) > -PAST * grid.cellPx) continue;
    if (at && touches(p, at, clearance, grid)) return p;
    const t = edgeHit(p.key, from, to, grid);
    if (t === null) continue;
    ray ||= castRay(from, to, { walls, grid, isOpen: isOpen || undefined });
    const x = from.x + t * (to.x - from.x), y = from.y + t * (to.y - from.y);
    if (ray.stoppedBy !== 'wall' || Math.hypot(ray.end.x - x, ray.end.y - y) > 0.01) continue;
    const stop = advanceTo(from, to, clearance, walls, grid);
    if (inFront(p.key, p.side, stop, grid) <= clearance + grid.cellPx / 20) return p;
  }
  return null;
}

// The other end of a portal among the portals of the room it leads to.
export function otherEnd(portal, mapId, portals) {
  for (const p of portals.values())
    if (p.pair === portal.pair && (portal.to !== mapId || p.key !== portal.key)) return p;
  return null;
}

const NEXT = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

// Where a token comes out: the square in front of the portal, or a free one
// beside it that can be walked to.
//   size   of the token, in squares; taken: Set of cell keys with a token on them
//   inMap  (col, row) → boolean
export function comesOutAt(portal, { grid, walls, size = 1, taken = new Set(), inMap = () => true }) {
  const p = pointBefore(portal.key, portal.side, Math.max(0.5, size / 2) * grid.cellPx, grid);
  if (size > 1) return p;
  const front = cellOf(p.x, p.y, grid);
  for (const [c, r] of NEXT) {
    const cell = { col: front.col + c, row: front.row + r };
    const at = { x: p.x + c * grid.cellPx, y: p.y + r * grid.cellPx };
    if (inFront(portal.key, portal.side, at, grid) > 0 && inMap(cell.col, cell.row) && !taken.has(cellKey(cell.col, cell.row))
      && reachable(front, cell, { walls, inMap: (col, row) => Math.abs(col - front.col) <= 1 && Math.abs(row - front.row) <= 1 }))
      return at;
  }
  return squareCentre(p.x, p.y, grid); // full: they stand on top of each other
}

// ---- arriving in the dark ----

// A character that came through a portal to where its player can't see: a
// locked room, or a square under fog. Its record keeps `dark: <room>` until the
// DM has opened both. A later move to another room ends it too.
export const cameInDark = (ch, room) => Boolean(room && ch?.dark === room);

// revealed: Set of cell keys, or null when not known yet
export function isLit({ unlocked, grid, revealed, pos }) {
  if (!unlocked || !grid || !revealed || !pos) return false;
  const c = cellOf(pos.x, pos.y, grid);
  return revealed.has(cellKey(c.col, c.row));
}

// What a player is shown from when their character comes out in the dark: first the
// dark screen for a while, even if the DM is quick to reveal the place, then the
// open rooms to look round in until the character can see.
export const DARK_MS = 7000;
export function createDarkScreen({ ms = DARK_MS, now = () => performance.now() } = {}) {
  let at = null, until = 0; // the dark spot it stands on
  return {
    // dark: can't the character see now? place: where it stands, as a string.
    // → 'screen' | 'looking' | null
    phase(dark, place) {
      if (dark) {
        if (at === null) until = now() + ms; // from one dark place to another: no second screen
        at = place;
      }
      if (place !== at || (!dark && now() >= until)) at = null;
      return at === null ? null : now() < until ? 'screen' : 'looking';
    },
    left: () => Math.max(0, until - now()),
    reset() { at = null; },
  };
}

// ---- how the DM sees one ----

// One colour per pair, away from the walls' red. A pair keeps its number (`tint`).
const HUES = [285, 190, 130, 55, 320, 220, 160, 90];
export const portalColor = tint => `hsl(${HUES[tint % HUES.length] ?? HUES[0]} 95% 68%)`;

// The number for a new pair: the one least used by the portals in its two rooms.
export function freeTint(portals) {
  const used = HUES.map(() => 0);
  for (const p of portals) used[p.tint % HUES.length]++;
  return used.indexOf(Math.min(...used));
}

// The arrow in front of its open side, as an SVG path: pointing at the wall
// for the way in, away from it for the way out.
export function arrowPath({ key, side, way }, grid) {
  const s = grid.cellPx, across = parseEdgeKey(key).kind === 'h';
  const at = (d, w) => {
    const p = pointBefore(key, side, d * s, grid);
    return across ? `${p.x + w * s} ${p.y}` : `${p.x} ${p.y + w * s}`;
  };
  const near = 0.1, far = 0.5, head = 0.14;
  let d = `M${at(near, 0)}L${at(far, 0)}`;
  if (way !== 'out') d += `M${at(near + head, -head)}L${at(near, 0)}L${at(near + head, head)}`;
  if (way !== 'in') d += `M${at(far - head, -head)}L${at(far, 0)}L${at(far - head, head)}`;
  return d;
}
