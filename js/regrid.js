// A room's grid changed: what is stored by square (fog, tints, walls, portals, the
// squares of prepared reveals) keeps its place on the picture and takes the new
// squares there. Tokens, pins, torches and lingering spells are stored in map px,
// so they stay where they are by themselves. Pure logic; the writes are in regridOps.js.
import { cellOf, cellRect, parseCellKey, cellKey } from './geometry.js';
import { allCellKeys } from './fogLogic.js';
import { WINDOW, edgeKey, parseEdgeKey, cornerPoint, snapCorner } from './walls.js';

// Are the squares the same? (Colour and opacity don't move anything.)
export const sameSquares = (a, b) => ['cellPx', 'offX', 'offY'].every(k => a[k] === b[k]);

// marks: {<cellKey>: value}; size: the map's {w, h}. Each new square takes what
// was at its middle, or at the middle of the part of it that is on the map.
export function regridCells(marks, from, to, size) {
  const out = {};
  for (const key of allCellKeys(to, size.w, size.h)) {
    const { col, row } = parseCellKey(key), r = cellRect(col, row, to);
    const mid = (a, len, end) => (Math.max(0, a) + Math.min(end, a + len)) / 2;
    const old = cellOf(mid(r.x, r.w, size.w), mid(r.y, r.h, size.h), from);
    const had = marks[cellKey(old.col, old.row)];
    if (had) out[key] = had;
  }
  return out;
}

// One edge → the one new edge that is nearest to its place.
export function moveEdge(key, from, to) {
  const { kind, col, row } = parseEdgeKey(key), a = cornerPoint({ col, row }, from), across = kind === 'h';
  const corner = snapCorner(a.x, a.y, to), half = from.cellPx / 2;
  const cell = cellOf(a.x + (across ? half : 0), a.y + (across ? 0 : half), to);
  return across ? edgeKey(kind, cell.col, corner.row) : edgeKey(kind, corner.col, cell.row);
}

// walls: {<edgeKey>: true or 'window'}. Each straight stretch goes to the nearest corners of
// the new grid as a whole, so walls that met still meet and no gap opens in one.
// Windows stay windows, one new square long at the least.
export function regridWalls(walls, from, to) {
  const lines = new Map(); // 'h_<row>' or 'v_<col>' → where along it there is a wall
  for (const key of Object.keys(walls)) {
    const e = parseEdgeKey(key);
    if (!e) continue;
    const [line, at] = e.kind === 'h' ? [`h_${e.row}`, e.col] : [`v_${e.col}`, e.row];
    if (!lines.has(line)) lines.set(line, []);
    lines.get(line).push(at);
  }
  const out = {};
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  for (const [line, places] of lines) {
    const [kind, n] = line.split('_'), across = kind === 'h', along = across ? 'col' : 'row', side = across ? 'row' : 'col';
    const oldKey = at => (across ? edgeKey(kind, at, n) : edgeKey(kind, n, at));
    const corner = at => cornerPoint({ [along]: at, [side]: Number(n) }, from);
    places.sort((a, b) => a - b);
    for (let i = 0; i < places.length;) {
      let end = i + 1;
      while (end < places.length && places[end] === places[end - 1] + 1) end++;
      const a = corner(places[i]), b = corner(places[end - 1] + 1);
      const first = snapCorner(a.x, a.y, to), last = snapCorner(b.x, b.y, to);
      if (first[along] === last[along]) { // too short for a new square: still a wall (a door)
        const mid = places[(i + end - 1) >> 1];
        out[moveEdge(oldKey(mid), from, to)] = walls[oldKey(mid)];
      }
      // Which square along the line, on one grid, holds the middle of square `at` of the other.
      const [offFrom, offTo] = across ? [from.offX, to.offX] : [from.offY, to.offY];
      const middle = (at, a, offA, b, offB) => Math.floor((offA + (at + 0.5) * a.cellPx - offB) / b.cellPx);
      const newKey = at => (across ? edgeKey(kind, at, first.row) : edgeKey(kind, first.col, at));
      for (let at = first[along]; at < last[along]; at++)
        out[newKey(at)] = walls[oldKey(clamp(middle(at, to, offTo, from, offFrom), places[i], places[end - 1]))];
      if (first[along] < last[along]) for (const at of places.slice(i, end))
        if (walls[oldKey(at)] === WINDOW) out[newKey(clamp(middle(at, from, offFrom, to, offTo), first[along], last[along] - 1))] = WINDOW;
      i = end;
    }
  }
  return out;
}

// portals: {<edgeKey>: record} (portals.js). Each goes to the edge nearest its
// place, or, where two would share one, to the next free edge along the same line.
export function regridPortals(portals, from, to) {
  const out = {};
  for (const [key, portal] of Object.entries(portals)) {
    if (!parseEdgeKey(key)) continue;
    const { kind, col, row } = parseEdgeKey(moveEdge(key, from, to));
    const along = n => (kind === 'h' ? edgeKey(kind, col + n, row) : edgeKey(kind, col, row + n));
    let n = 0;
    while (out[along(n)]) n = n > 0 ? -n : 1 - n; // 0, 1, -1, 2, -2, …
    out[along(n)] = portal;
  }
  return out;
}

// A portal's edge is always a wall as well.
function wallPortals(out) {
  for (const [path, portals] of Object.entries(out)) {
    if (!path.endsWith('/portals') || !portals) continue;
    const walls = path.replace(/portals$/, 'walls');
    out[walls] = { ...out[walls], ...Object.fromEntries(Object.keys(portals).map(k => [k, true])) };
  }
  return out;
}

// A prepared reveal's squares: as other squares, but never none at all.
function regridReveal(cells, from, to, size) {
  const out = regridCells(cells, from, to, size);
  if (Object.keys(out).length) return out;
  return Object.fromEntries(Object.keys(cells).map(k => {
    const { col, row } = parseCellKey(k), r = cellRect(col, row, from), c = cellOf(r.x + r.w / 2, r.y + r.h / 2, to);
    return [cellKey(c.col, c.row), true];
  }));
}

// What a room has stored by square → {<path from the campaign>: value or null}.
// room: {fog, walls, tints, portals, reveals}, as stored.
export function bySquare(mapId, { fog, walls, tints, portals, reveals }) {
  const out = { [`maps/${mapId}/fog`]: fog ?? null, [`maps/${mapId}/walls`]: walls ?? null, [`maps/${mapId}/tints`]: tints ?? null };
  if (portals) out[`maps/${mapId}/portals`] = portals;
  for (const [id, r] of Object.entries(reveals || {})) if (r.cells) out[`reveals/${mapId}/${id}/cells`] = r.cells;
  return out;
}

// The same places on another grid.
export function regrid(stored, from, to, size) {
  return wallPortals(Object.fromEntries(Object.entries(stored).map(([path, value]) => {
    if (!value) return [path, null];
    const moved = path.endsWith('/walls') ? regridWalls(value, from, to)
      : path.endsWith('/portals') ? regridPortals(value, from, to)
      : path.endsWith('/cells') ? regridReveal(value, from, to, size) : regridCells(value, from, to, size);
    return [path, Object.keys(moved).length ? moved : null];
  })));
}

const flat = v => JSON.stringify(Object.entries(v || {}).sort(([a], [b]) => (a < b ? -1 : 1)));

// Back to the grid of before. before, written: bySquare() then and as the change
// wrote it; now: what is there today, on the grid `grid`. What nobody touched since
// gets exactly what it had; what was drawn since goes along to the old squares.
export function regridBack({ before, written, now, grid, old, size }) {
  const back = regrid(now, grid, old, size);
  for (const path of Object.keys(back))
    if (path in written && flat(now[path]) === flat(written[path])) back[path] = before[path];
  return wallPortals(back);
}
