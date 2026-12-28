// Lingering spells: a Web, a Wall of Fire or a Fog Cloud that stays on the map
// until it ends. Pure logic; spellOps.js does the reading and writing. The board
// only shows where one is: what it does to whoever stands in it is up to the
// table. Rounds count down as they do for conditions (conditions.js).
//
// The Dungeon Master's are kept with the room, a player's with their character's
// place on the board, because players may not write to a room:
//   campaigns/<cid>/maps/<mapId>/spells/<id>
//   campaigns/<cid>/characters/<charId>/spells/<id>   with `room`, the room it is in
//     = { name, look, shape, size, x, y, x2?, y2?, rounds?, clock? }
// size in feet: a circle's radius, a square's side, a wall's length. x, y in map
// px: the middle, or a wall's one end, with x2, y2 the other.
// Spaces as in geometry.js: world px, grid = { cellPx, offX, offY }.
import { cellOf, cellKey, cellRect } from './geometry.js';
import { roundsLeft, startUpdates } from './conditions.js';

export const SHAPES = [
  { id: 'circle', label: 'Circle', size: 'Radius' },
  { id: 'square', label: 'Square', size: 'Side' },
  { id: 'wall', label: 'Wall', size: 'Longest it can be' },
];
// How it looks (spellArt.js draws it).
export const LOOKS = [
  { id: 'web', label: 'Web' }, { id: 'fire', label: 'Fire' }, { id: 'fog', label: 'Fog' }, { id: 'dark', label: 'Darkness' },
  { id: 'poison', label: 'Poison' }, { id: 'thorns', label: 'Thorns' }, { id: 'ice', label: 'Ice' }, { id: 'grease', label: 'Grease' },
  { id: 'light', label: 'Light' }, { id: 'magic', label: 'Magic' },
];

const preset = (name, icon, look, shape, size, rounds = null) => ({ name, icon, look, shape, size, rounds });
// The sizes from the rules at the lowest spell level. rounds: only for those
// that last a minute; the others outlast a fight.
export const PRESETS = [
  preset('Web', '🕸', 'web', 'square', 20),
  preset('Wall of Fire', '🔥', 'fire', 'wall', 60, 10),
  preset('Fog Cloud', '🌫', 'fog', 'circle', 20),
  preset('Darkness', '⚫', 'dark', 'circle', 15),
  preset('Entangle', '🌿', 'thorns', 'square', 20, 10),
  preset('Spike Growth', '🌵', 'thorns', 'circle', 20),
  preset('Grease', '💧', 'grease', 'square', 10, 10),
  preset('Stinking Cloud', '🤢', 'poison', 'circle', 20, 10),
  preset('Cloudkill', '☠', 'poison', 'circle', 20),
  preset('Moonbeam', '🌙', 'light', 'circle', 5, 10),
  preset('Silence', '🔇', 'magic', 'circle', 20),
  preset('Wall of Ice', '🧊', 'ice', 'wall', 100),
];
export const OWN = { ...preset('My spell', '✨', 'magic', 'circle', 20), own: true };

export const NAME_MAX = 40;
export const SIZE_MAX = 300;
const WALL_CELLS = 0.8; // how wide a wall is drawn, in squares

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const has = (list, id) => list.some(x => x.id === id);

// What was chosen, tidied up → {name, look, shape, size}, or null when the size is no good.
export function cleanChoice({ name, look, shape, size } = {}) {
  const feet = Math.min(SIZE_MAX, Math.round(Number(size)));
  if (!(feet >= 5) || !has(SHAPES, shape)) return null;
  return { name: String(name ?? '').trim().slice(0, NAME_MAX) || 'Spell', look: has(LOOKS, look) ? look : 'magic', shape, size: feet };
}

// A stored one, safe to draw, or null.
export function cleanSpell(raw) {
  const spell = cleanChoice(raw || {});
  if (!spell || !isNum(raw.x) || !isNum(raw.y)) return null;
  if (spell.shape !== 'wall') return { ...spell, x: raw.x, y: raw.y };
  return isNum(raw.x2) && isNum(raw.y2) ? { ...spell, x: raw.x, y: raw.y, x2: raw.x2, y2: raw.y2 } : null;
}

// ---- placing ----

const corner = (p, grid) => ({
  x: grid.offX + Math.round((p.x - grid.offX) / grid.cellPx) * grid.cellPx,
  y: grid.offY + Math.round((p.y - grid.offY) / grid.cellPx) * grid.cellPx,
});

// Where the middle goes for a pointer at p: on a corner of the grid, as the
// rules have it, or in the middle of a square when a square area is an odd
// number of squares wide.
export function snapSpell({ shape, size }, p, grid) {
  if (shape !== 'square' || Math.round(size / 5) % 2 === 0) return corner(p, grid);
  const c = cellOf(p.x, p.y, grid), r = cellRect(c.col, c.row, grid);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

// A wall pulled from one point towards another: from corner to corner, and no
// longer than it may be. → {x, y, x2, y2, ft}
export function pullWall({ size }, from, to, grid) {
  const a = corner(from, grid), b = corner(to, grid);
  const long = Math.hypot(b.x - a.x, b.y - a.y) / grid.cellPx * 5, k = long > size ? size / long : 1;
  return { x: a.x, y: a.y, x2: a.x + (b.x - a.x) * k, y2: a.y + (b.y - a.y) * k, ft: Math.round(long * k) };
}

// The box to draw it in, in world px: turned by `turn` radians about its middle.
export function spellBox(s, grid) {
  const px = grid.cellPx;
  if (s.shape === 'wall') {
    const w = Math.hypot(s.x2 - s.x, s.y2 - s.y), h = px * WALL_CELLS;
    return { x: (s.x + s.x2) / 2 - w / 2, y: (s.y + s.y2) / 2 - h / 2, w, h, turn: Math.atan2(s.y2 - s.y, s.x2 - s.x) };
  }
  const side = s.size / 5 * px * (s.shape === 'circle' ? 2 : 1);
  return { x: s.x - side / 2, y: s.y - side / 2, w: side, h: side, turn: 0 };
}

// Does any of it lie on a revealed square? A player is told nothing about one
// that doesn't, not even that it is there.
export function onOpenGround(s, revealed, grid) {
  const px = grid.cellPx, open = (x, y) => { const c = cellOf(x, y, grid); return revealed.has(cellKey(c.col, c.row)); };
  if (s.shape === 'wall') {
    const steps = Math.max(1, Math.ceil(Math.hypot(s.x2 - s.x, s.y2 - s.y) / (px / 4)));
    for (let i = 0; i <= steps; i++) if (open(s.x + (s.x2 - s.x) * i / steps, s.y + (s.y2 - s.y) * i / steps)) return true;
    return false;
  }
  const box = spellBox(s, grid), from = cellOf(box.x + 1, box.y + 1, grid), to = cellOf(box.x + box.w - 1, box.y + box.h - 1, grid);
  for (let col = from.col; col <= to.col; col++) for (let row = from.row; row <= to.row; row++) {
    if (!revealed.has(cellKey(col, row))) continue;
    if (s.shape === 'square') return true;
    const r = cellRect(col, row, grid); // the point of the square nearest to the middle
    const dx = Math.max(r.x - s.x, 0, s.x - r.x - r.w), dy = Math.max(r.y - s.y, 0, s.y - r.y - r.h);
    if (Math.hypot(dx, dy) < box.w / 2 - 1) return true;
  }
  return false;
}

// ---- which there are ----

// Every spell in a room that has not ended, oldest first:
// [{name, look, shape, size, x, y, x2?, y2?, id, charId, at, left}]. charId null: the DM's.
export function spellsIn(mapId, { stored, characters, battle }) {
  const all = [
    ...Object.entries(stored || {}).map(([id, raw]) => ({ id, charId: null, raw })),
    ...Object.entries(characters || {}).flatMap(([charId, ch]) => Object.entries(ch?.spells || {})
      .filter(([, raw]) => raw?.room === mapId).map(([id, raw]) => ({ id, charId, raw }))),
  ];
  return all.map(({ id, charId, raw }) => ({ clean: cleanSpell(raw), id, charId, at: Number(raw?.at) || 0, left: roundsLeft(raw, battle) }))
    .filter(s => s.clean && s.left !== 0)
    .sort((a, b) => a.at - b.at)
    .map(({ clean, ...rest }) => ({ ...clean, ...rest }));
}

// {id: null} for a character's stored ones that can go with the next write:
// over, or in a room that is gone. rooms: the ids there are.
export const goneUpdates = (stored, battle, rooms) => Object.fromEntries(Object.entries(stored || {})
  .filter(([, s]) => roundsLeft(s, battle) === 0 || (rooms && !rooms.includes(s?.room))).map(([id]) => [id, null]));

// {id/clock: clock} for a battle to begin in a room (null: whatever the room).
export const clockUpdates = (stored, clock, room = null) => startUpdates(
  Object.fromEntries(Object.entries(stored || {}).filter(([, s]) => !room || s?.room === room)), clock);
