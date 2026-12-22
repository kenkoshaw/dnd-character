// The measure tool's ruler: press on the map and drag to read a distance.
// It streams like a token drag (campaigns/<cid>/drags/<sessionId>), so
// everyone with rulers on sees it, and it is gone on release.
import { cellOf, cellRect } from './geometry.js';

// The centre of the square a world point is in: both ends of the ruler snap
// there, so the line shows the squares that distanceFt counts.
export function cellCentre(p, grid) {
  const c = cellOf(p.x, p.y, grid);
  const r = cellRect(c.col, c.row, grid);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

// What the tool writes while measuring. `by` is the uid the rules check;
// `measure` tells other screens it is not a token being moved.
export function measureDrag({ uid, mapId, start, current }) {
  return { by: uid, startX: start.x, startY: start.y, x: current.x, y: current.y, mapId, measure: true };
}
