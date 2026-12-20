// Pure coordinate/grid math. No imports, no DOM, no Firebase.
// Spaces: screen px (viewport) ↔ world px (map image pixels) ↔ grid cells.
// view = { panX, panY, zoom }; grid = { cellPx, offX, offY }.

export function screenToWorld(sx, sy, view) {
  return { x: (sx - view.panX) / view.zoom, y: (sy - view.panY) / view.zoom };
}

export function worldToScreen(x, y, view) {
  return { x: x * view.zoom + view.panX, y: y * view.zoom + view.panY };
}

export function cellOf(x, y, grid) {
  return {
    col: Math.floor((x - grid.offX) / grid.cellPx),
    row: Math.floor((y - grid.offY) / grid.cellPx),
  };
}

export function cellKey(col, row) { return `${col}_${row}`; }

export function parseCellKey(key) {
  const [col, row] = key.split('_').map(Number);
  return { col, row };
}

export function cellRect(col, row, grid) {
  return {
    x: grid.offX + col * grid.cellPx,
    y: grid.offY + row * grid.cellPx,
    w: grid.cellPx,
    h: grid.cellPx,
  };
}

// Feet between two points: 5 ft per square entered, diagonals included
// (Player's Handbook grid rule), counted between the two points' cells.
export function distanceFt(a, b, grid) {
  const ca = cellOf(a.x, a.y, grid), cb = cellOf(b.x, b.y, grid);
  return Math.max(Math.abs(cb.col - ca.col), Math.abs(cb.row - ca.row)) * 5;
}

// Keeps the map covering the viewport, so the view never pans into empty
// space. On an axis where the scaled map is smaller than the viewport (only
// at minimum zoom), the map is centred instead. No map yet → unchanged.
export function clampView(view, viewW, viewH, mapW, mapH) {
  if (!(mapW > 0 && mapH > 0)) return view;
  const axis = (pan, viewLen, mapLen) => {
    const scaled = mapLen * view.zoom;
    if (scaled <= viewLen) return (viewLen - scaled) / 2;
    return Math.min(0, Math.max(viewLen - scaled, pan));
  };
  return { ...view, panX: axis(view.panX, viewW, mapW), panY: axis(view.panY, viewH, mapH) };
}

// Two points on grid intersections, with the tile counts between them along
// each axis (points may be diagonal). Either count can be omitted (0/blank)
// when the points share a row/column; cells stay square — when both axes are
// given the estimates are averaged. Returns null when no axis is usable
// (count < 1 or span < 1px) so callers can show an error instead of
// persisting NaN/Infinity grid state.
export function calibrate(p1, p2, nx, ny) {
  const dx = Math.abs(p2.x - p1.x), dy = Math.abs(p2.y - p1.y);
  const estimates = [];
  // An axis only counts when it implies a sane cell (≥ 5px) — this also
  // discards a few pixels of accidental slope on otherwise-straight points.
  if (Number.isFinite(nx) && nx >= 1 && dx / nx >= 5) estimates.push(dx / nx);
  if (Number.isFinite(ny) && ny >= 1 && dy / ny >= 5) estimates.push(dy / ny);
  if (!estimates.length) return null;
  const cellPx = estimates.reduce((a, b) => a + b, 0) / estimates.length;
  const mod = v => ((v % cellPx) + cellPx) % cellPx;
  return { cellPx, offX: mod(p1.x), offY: mod(p1.y) };
}

// Doors sit ON a grid line (h or v), one cell long, center snapped to
// half-cell steps along the line so a door may straddle two cells.
export function snapDoor(x, y, grid) {
  const { cellPx, offX, offY } = grid;
  const half = cellPx / 2;
  const vx = offX + Math.round((x - offX) / cellPx) * cellPx; // nearest vertical line
  const hy = offY + Math.round((y - offY) / cellPx) * cellPx; // nearest horizontal line
  if (Math.abs(x - vx) <= Math.abs(y - hy)) {
    return { x: vx, y: offY + Math.round((y - offY) / half) * half, orientation: 'v' };
  }
  return { x: offX + Math.round((x - offX) / half) * half, y: hy, orientation: 'h' };
}

// Players may only move within revealed cells (token center decides).
// Returns the proposed point if its cell is revealed, else lastValid.
export function clampToRevealed(x, y, lastValid, grid, revealedSet) {
  const c = cellOf(x, y, grid);
  return revealedSet.has(cellKey(c.col, c.row)) ? { x, y } : { x: lastValid.x, y: lastValid.y };
}

// Was a token really dragged, rather than clicked? Judged on the raw pointer
// path (before any clamp), so a click near the map edge is still a click.
export function dragMoved(start, end, thresholdPx = 3) {
  return Math.hypot(end.x - start.x, end.y - start.y) > thresholdPx;
}
