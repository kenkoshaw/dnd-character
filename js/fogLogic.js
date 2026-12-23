// Fog-of-war semantics. Fog state = Set of revealed cell keys ("col_row").
import { cellOf, cellKey } from './geometry.js';

// Press = hide squares; Ctrl (or ⌘ on Mac) + press = reveal them.
// Decided once, when the press starts.
export function strokeModeFor(event) {
  return event.ctrlKey || event.metaKey ? 'removeFog' : 'addFog';
}

// Firebase multi-path update object for the map's fog/ node.
// addFog deletes revealed keys (null); removeFog writes true.
export function strokeUpdates(mode, cellKeys, revealedSet) {
  const updates = {};
  for (const k of cellKeys) {
    if (mode === 'addFog' && revealedSet.has(k)) updates[k] = null;
    else if (mode === 'removeFog' && !revealedSet.has(k)) updates[k] = true;
  }
  return updates;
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
