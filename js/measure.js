// The measure tool's ruler: press on the map and drag to read a distance.
// It streams like a token drag (campaigns/<cid>/drags/<sessionId>), so
// everyone sees it, and it is gone on release.

// Feet in a straight line between two world points, to the nearest foot.
// Unlike distanceFt (movement), it does not count whole squares.
export const straightFt = (a, b, grid) => Math.round(Math.hypot(b.x - a.x, b.y - a.y) / grid.cellPx * 5);

// What the tool writes while measuring. `by` is the uid the rules check;
// `measure` tells other screens it is not a token being moved.
export function measureDrag({ uid, mapId, start, current }) {
  return { by: uid, startX: start.x, startY: start.y, x: current.x, y: current.y, mapId, measure: true };
}
