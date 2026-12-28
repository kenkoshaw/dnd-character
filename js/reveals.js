// Prepared reveals: squares and NPCs that the Dungeon Master gets ready in
// advance, to open up and put on the map in one go. Pure logic; the writes are
// in revealOps.js.
//
// campaigns/<cid>/reveals/<mapId>/<id> = {
//   name, at,
//   cells: {<cellKey>: true},                  squares it reveals
//   npcs:  {<monsterId>: {libRef, size, x, y}} who comes with it
// }
// It is kept apart from maps/<mapId>, which every player's browser loads, and
// only the DM's browser ever reads it: nothing prepared can show on a player's
// screen. An NPC keeps its id when it arrives, so revealing twice (two windows)
// never makes two of it.
import { cellOf, cellKey, parseCellKey, cellRect } from './geometry.js';

export const NAME_MAX = 40;

// What was painted, tidied up → {reveal} to store, or {error} to tell the DM.
export function cleanReveal({ name, cells, npcs, number = 1 }) {
  if (![...cells].length && !Object.keys(npcs).length) return { error: 'Paint some squares or place an NPC first.' };
  return {
    reveal: {
      name: String(name ?? '').trim().slice(0, NAME_MAX) || `Reveal ${number}`,
      cells: Object.fromEntries([...cells].map(k => [k, true])),
      npcs: { ...npcs },
    },
  };
}

// The DM's list for one room, in the order they were made.
export const revealList = all => Object.entries(all || {})
  .map(([id, r]) => ({ id, ...r, cells: r.cells || {}, npcs: r.npcs || {} }))
  .sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));

// "24 squares · 2 × Goblin, Ogre"
export function factsText({ cells, npcs }, library) {
  const squares = Object.keys(cells).length;
  const kinds = new Map();
  for (const n of Object.values(npcs)) {
    const label = library?.[n.libRef]?.label;
    if (label) kinds.set(label, (kinds.get(label) || 0) + 1);
  }
  return [
    squares ? `${squares} square${squares === 1 ? '' : 's'}` : '',
    [...kinds].sort(([a], [b]) => a.localeCompare(b)).map(([label, n]) => (n > 1 ? `${n} × ${label}` : label)).join(', '),
  ].filter(Boolean).join(' · ');
}

// What revealing it writes, and what takes that back, both relative to
// campaigns/<cid>. One update, so that the players get squares and NPCs at the
// same moment. Only squares hidden until now are written: taking it back leaves
// the ones that were already open.
//   revealed: the room's open squares; library: monsterLibrary
export function revealWrites({ mapId, reveal, revealed, library }) {
  const { id, cells, npcs, ...rest } = reveal;
  const writes = { [`reveals/${mapId}/${id}`]: null };
  const undo = { [`reveals/${mapId}/${id}`]: { ...rest, cells, npcs } };
  const put = (path, value) => { writes[path] = value; undo[path] = null; };
  for (const k of Object.keys(cells)) if (!revealed.has(k)) put(`maps/${mapId}/fog/${k}`, true);
  for (const [npcId, { libRef, size, x, y }] of Object.entries(npcs)) {
    const max = library?.[libRef]?.defaultMaxHp;
    if (!max) continue; // its kind is gone
    put(`maps/${mapId}/monsters/${npcId}`, { libRef, size, x, y, hp: { cur: max, max }, hpVisible: false });
  }
  return { writes, undo };
}

// The NPCs that would still stand under fog once it is revealed.
export const stillHidden = ({ cells, npcs }, revealed, grid) => Object.values(npcs).filter(n => {
  const c = cellOf(n.x, n.y, grid), key = cellKey(c.col, c.row);
  return !cells[key] && !revealed.has(key);
});

// The id of the NPC at a point of the map (the one on top), or null.
export function npcAt(npcs, x, y, cellPx) {
  return Object.keys(npcs).findLast(id => Math.hypot(npcs[id].x - x, npcs[id].y - y) <= npcs[id].size * cellPx / 2) ?? null;
}

// The outline and the filling of a set of squares, as SVG paths, and where its
// name goes: the top left square.
export function areaPaths(cells, grid) {
  const keys = new Set(cells);
  let fill = '', outline = '', corner = null;
  for (const k of keys) {
    const { col, row } = parseCellKey(k);
    const { x, y, w, h } = cellRect(col, row, grid);
    fill += `M${x} ${y}h${w}v${h}h${-w}z`;
    if (!keys.has(cellKey(col, row - 1))) outline += `M${x} ${y}h${w}`;
    if (!keys.has(cellKey(col, row + 1))) outline += `M${x} ${y + h}h${w}`;
    if (!keys.has(cellKey(col - 1, row))) outline += `M${x} ${y}v${h}`;
    if (!keys.has(cellKey(col + 1, row))) outline += `M${x + w} ${y}v${h}`;
    if (!corner || y < corner.y || (y === corner.y && x < corner.x)) corner = { x, y };
  }
  return { fill, outline, corner };
}
