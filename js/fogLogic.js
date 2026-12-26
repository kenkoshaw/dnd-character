// Fog-of-war semantics. Fog state = Set of revealed cell keys ("col_row").
import { cellOf, cellKey, cellRect, parseCellKey } from './geometry.js';

// Press = hide squares; Ctrl (or ⌘ on Mac) + press = reveal them.
// Decided once, when the press starts.
export function strokeModeFor(event) {
  return event.ctrlKey || event.metaKey ? 'removeFog' : 'addFog';
}

// Hides (addFog) or reveals (removeFog) squares in the set itself.
// → the keys that changed, which is what unpaint needs to take it back.
export function paint(mode, cellKeys, revealed) {
  const changed = [];
  for (const k of cellKeys) {
    if (revealed.has(k) !== (mode === 'addFog')) continue;
    if (mode === 'addFog') revealed.delete(k); else revealed.add(k);
    changed.push(k);
  }
  return changed;
}
export const unpaint = (mode, changed, revealed) =>
  paint(mode === 'addFog' ? 'removeFog' : 'addFog', changed, revealed);

// Firebase multi-path update object for the map's fog/ node that turns one
// set of revealed squares into another: true reveals, null hides.
export function fogUpdates(before, after) {
  const updates = {};
  for (const k of before) if (!after.has(k)) updates[k] = null;
  for (const k of after) if (!before.has(k)) updates[k] = true;
  return updates;
}

// The smallest box round every revealed square, in world px and never past the
// map's edge: as far as a player may look. null when nothing is revealed.
export function revealedArea(revealed, grid, mapW, mapH) {
  if (!(grid?.cellPx > 0)) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const key of revealed) {
    const { col, row } = parseCellKey(key);
    const c = cellRect(col, row, grid);
    const l = Math.max(0, c.x), t = Math.max(0, c.y), r = Math.min(mapW, c.x + c.w), b = Math.min(mapH, c.y + c.h);
    if (!(r > l && b > t)) continue; // off the map
    x0 = Math.min(x0, l); y0 = Math.min(y0, t); x1 = Math.max(x1, r); y1 = Math.max(y1, b);
  }
  return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export const BRUSH_MAX = 15;
export const clampBrush = n => Math.min(BRUSH_MAX, Math.max(1, Math.round(n) || 1));

const WHEEL_STEP = 24; // px of trackpad swipe per brush size

// Scrolling with the fog tool on sizes the brush. e: a wheel event's
// {deltaX, deltaY, deltaMode}; rest: px left over from the last call.
// inverted: "natural" scrolling, where swiping up reports a positive delta.
// → { steps, rest }: how many sizes to grow (up) or shrink (down).
export function brushWheel(e, rest, inverted) {
  const up = e.deltaY * (inverted ? 1 : -1);
  const isNotch = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 100 && e.deltaX === 0);
  if (isNotch) return { steps: Math.sign(up), rest: 0 };
  const total = rest + up;
  const steps = Math.trunc(total / WHEEL_STEP);
  return { steps, rest: total - steps * WHEEL_STEP };
}

// Every cell key overlapping a mapW x mapH image (for "reveal all").
export function allCellKeys(grid, mapW, mapH) {
  const tl = cellOf(0, 0, grid);
  const br = cellOf(mapW - 1, mapH - 1, grid);
  const keys = [];
  for (let c = tl.col; c <= br.col; c++)
    for (let r = tl.row; r <= br.row; r++) keys.push(cellKey(c, r));
  return keys;
}

// Every cell on the straight line from cell a to cell b, both included.
// A fast drag reports few pointer positions; painting only the cell under
// each would leave gaps between them.
export function cellsBetween(a, b) {
  const steps = Math.max(Math.abs(b.col - a.col), Math.abs(b.row - a.row));
  const cells = [];
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    cells.push({ col: Math.round(a.col + (b.col - a.col) * t), row: Math.round(a.row + (b.row - a.row) * t) });
  }
  return cells;
}
