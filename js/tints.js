// Tints: squares of the map coloured by the DM (tintTool.js, tintLayer.js). Pure logic.
// Only a look: they change no rule, and players see them on revealed squares only.
//
// campaigns/<cid>/maps/<mapId>/tints/<col_row>  the id of a tint from the list below
import { parseCellKey } from './geometry.js';

// shades: each square of a tint gets one of them: a patchwork of lighter and darker squares.
export const TINTS = [
  { id: 'grey', label: 'Grey', shades: ['#b0b2b7', '#a3a7ac', '#bbbdbf', '#9a9da3', '#acadab'] },
  { id: 'green', label: 'Green', shades: ['#9cba83', '#8eb077', '#aac490', '#7fa56c', '#97b686'] },
  { id: 'blue', label: 'Blue', shades: ['#8cb7d3', '#7caacb', '#9cc2d9', '#719dc2', '#86b6cc'] },
  { id: 'brown', label: 'Brown', shades: ['#bda07d', '#b19371', '#c6ac8c', '#a48666', '#b99a80'] },
  { id: 'sand', label: 'Sand', shades: ['#dccb9a', '#d2c08a', '#e3d5ac', '#cab680', '#d9c79f'] },
  { id: 'red', label: 'Red', shades: ['#d09081', '#c78275', '#d89f91', '#bd7569', '#cf8c86'] },
  { id: 'purple', label: 'Purple', shades: ['#b09ccc', '#a38ec2', '#bcacd4', '#9782b9', '#ac98c3'] },
  { id: 'dark', label: 'Dark', shades: ['#6b6f79', '#61656f', '#757982', '#595d66', '#696b76'] },
];
const byId = new Map(TINTS.map(t => [t.id, t]));

// What is stored → only squares with a tint that exists.
export const cleanTints = raw => Object.fromEntries(Object.entries(raw || {}).filter(([, id]) => byId.has(id)));

// How one square looks: { shade, specks: [{x, y, w, h}] }, the specks being small
// darker marks in parts of the square. It looks random but follows from the
// square and the tint, so every browser draws the same, and none of it is stored.
export function squareLook(id, key) {
  const { col, row } = parseCellKey(key), { shades } = byId.get(id);
  let h = Math.imul(col + 1013, 0x9e3779b1) ^ Math.imul(row + 2017, 0x85ebca6b) ^ Math.imul(id.charCodeAt(0) * 31 + id.length, 0xc2b2ae35);
  const random = () => { // 0 up to 1
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    h = (h ^ (h >>> 15)) + 0x6d2b79f5 | 0;
    return (h >>> 0) / 2 ** 32;
  };
  return {
    shade: shades[Math.floor(random() * shades.length)],
    specks: Array.from({ length: 3 + Math.floor(random() * 4) }, () =>
      ({ x: 0.08 + random() * 0.78, y: 0.08 + random() * 0.82, w: 0.04 + random() * 0.08, h: 0.02 + random() * 0.03 })),
  };
}

// Gives squares a tint, or (id null) takes it off, in the object itself.
// → [[key, what it had]] of the squares that changed: what unpaintTint needs.
export function paintTint(keys, id, tints) {
  const changed = [];
  for (const k of keys) {
    const had = tints[k] ?? null;
    if (had === id) continue;
    changed.push([k, had]);
    if (id) tints[k] = id; else delete tints[k];
  }
  return changed;
}
export function unpaintTint(changed, tints) {
  for (const [k, had] of changed) if (had) tints[k] = had; else delete tints[k];
}

// Firebase multi-path update for the map's tints/ node: only what differs.
export function tintUpdates(before, after) {
  const updates = {};
  for (const k of Object.keys(before)) if (!after[k]) updates[k] = null;
  for (const [k, id] of Object.entries(after)) if (before[k] !== id) updates[k] = id;
  return updates;
}
