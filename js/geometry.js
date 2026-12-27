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

// How wide a character's token is drawn, in squares.
export const CHARACTER_SIZE = 0.9;

// The centre of the square that holds a point.
export function squareCentre(x, y, grid) {
  const c = cellOf(x, y, grid);
  const r = cellRect(c.col, c.row, grid);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

// Feet between two points: 5 ft per square entered, diagonals included
// (Player's Handbook grid rule), counted between the two points' cells.
export function distanceFt(a, b, grid) {
  const ca = cellOf(a.x, a.y, grid), cb = cellOf(b.x, b.y, grid);
  return Math.max(Math.abs(cb.col - ca.col), Math.abs(cb.row - ca.row)) * 5;
}

// The part of the map a view may show: area = { x, y, w, h } in world px.
// The Dungeon Master's is the whole map, a player's is revealedArea (fogLogic.js).
export const ZOOM_MAX = 4;

// Empty space left round the area at every zoom, in screen px. The same on all
// sides, so it tells a player nothing about where more map lies. In a window
// under four borders wide or high it shrinks, or no room would be left for the map.
export const VIEW_BORDER = 124;
export const borderFor = (viewW, viewH) => Math.min(VIEW_BORDER, viewW / 4, viewH / 4);

// The zoom at which the whole area and its border just fit the viewport: the zoom-out limit.
export function fitZoom(viewW, viewH, area) {
  const border = 2 * borderFor(viewW, viewH);
  return Math.min(ZOOM_MAX, (viewW - border) / area.w, (viewH - border) / area.h);
}

// Stops the view panning further past the area than its border. On an axis
// where the scaled area and both borders are smaller than the viewport, the
// area is centred instead. No area → unchanged.
export function clampView(view, viewW, viewH, area) {
  if (!(area?.w > 0 && area.h > 0)) return view;
  const border = borderFor(viewW, viewH);
  const axis = (pan, viewLen, from, len) => {
    const start = from * view.zoom, scaled = len * view.zoom;
    if (scaled + 2 * border <= viewLen) return (viewLen - scaled) / 2 - start;
    return Math.min(border - start, Math.max(viewLen - border - scaled - start, pan));
  };
  return { ...view, panX: axis(view.panX, viewW, area.x, area.w), panY: axis(view.panY, viewH, area.y, area.h) };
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

// Players may only move within revealed cells (token center decides).
// Returns the proposed point if its cell is revealed, else lastValid.
export function clampToRevealed(x, y, lastValid, grid, revealedSet) {
  const c = cellOf(x, y, grid);
  return revealedSet.has(cellKey(c.col, c.row)) ? { x, y } : { x: lastValid.x, y: lastValid.y };
}
