// Pushing a token away from whoever hit it. Pure: no DOM, no Firebase.
// Spaces as in geometry.js: world px, grid = { cellPx, offX, offY }.
import { CHARACTER_SIZE } from './geometry.js';
import { insideMap, advanceTo, wallClearance } from './walls.js';

export const MAX_PUSH_FT = 60;

// Whole squares only: 12 → 10. Anything unusable → 0.
export const cleanPush = v => Math.max(0, Math.min(MAX_PUSH_FT, Math.floor((Number(v) || 0) / 5) * 5));

// How far a rules text pushes, in feet (0: it doesn't). Reads the first
// distance after "push", "shove" or "knock back" in the same sentence;
// "within 5 feet" is a reach, not a push.
const PUSH_RE = /\b(?:push(?:ed|es|ing)?|shov(?:ed?|es|ing)|knock(?:ed|s|ing)?(?:\s+\w+){0,3}?\s+back(?:wards?)?)\b(?:(?!\bwithin\b)[^.]){0,90}?\b(\d+)[\s-]*(?:feet|foot|ft)\b/i;
export function pushFeet(text) {
  const plain = String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|\s+/g, ' ');
  return cleanPush(PUSH_RE.exec(plain)?.[1]);
}

// One of the eight directions of the grid, as {dx, dy} in squares, from a
// towards b. null when they are on the same spot.
export function pushDirection(a, b) {
  const x = b.x - a.x, y = b.y - a.y;
  if (Math.hypot(x, y) < 1) return null;
  const angle = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4);
  return { dx: Math.round(Math.cos(angle)), dy: Math.round(Math.sin(angle)) };
}

// The points of a token that must stay on the map: its
// centre, or the four square centres a 2×2 token covers.
function bodyPoints(p, size, cellPx) {
  if (size < 2) return [p];
  const h = cellPx / 2;
  return [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => ({ x: p.x + x, y: p.y + y }));
}

const overlaps = (a, b, cellPx) => {
  const reach = ((a.size + b.size) / 2 - 0.2) * cellPx; // touching edges is fine
  return Math.abs(a.x - b.x) < reach && Math.abs(a.y - b.y) < reach;
};

// Pushes a token square by square, straight away from `from`, until the
// distance is used up, a wall stops it (part of a square on, if there is room)
// or the next square is off the map or taken by another token.
//   target  {x, y, size, kind?}; others [{x, y, size}] (size in squares)
//   mapSize {w, h}; walls: Set of edge keys
// → {x, y, ft} where it ends up and how far that was
export function pushedTo({ from, target, ft, grid, mapSize, walls, others = [] }) {
  const size = target.size || 1;
  const width = size * grid.cellPx * (target.kind === 'char' ? CHARACTER_SIZE : 1); // as drawn
  const dir = pushDirection(from, target);
  let at = { x: target.x, y: target.y }, moved = 0;
  // Already standing on each other: not in the way.
  const inWay = others.filter(o => !overlaps({ ...at, size }, o, grid.cellPx));
  for (let left = cleanPush(ft); dir && left > 0; left -= 5) {
    const next = { x: at.x + dir.dx * grid.cellPx, y: at.y + dir.dy * grid.cellPx };
    const stop = advanceTo(at, next, wallClearance(width), walls, grid);
    const gone = Math.hypot(stop.x - at.x, stop.y - at.y);
    const blocked = gone < 1
      || bodyPoints(stop, size, grid.cellPx).some(p => !insideMap(p.x, p.y, grid, mapSize.w, mapSize.h))
      || inWay.some(o => overlaps({ ...stop, size }, o, grid.cellPx));
    if (blocked) break;
    moved += 5 * gone / Math.hypot(next.x - at.x, next.y - at.y); // the share of this step
    at = stop;
    if (stop !== next) break; // against a wall
  }
  return { ...at, ft: Math.round(moved * 10) / 10 };
}
