// Private pins: the Dungeon Master's own notes on the map (a trap, loot, what an
// NPC knows). Pure logic; the writes are in pinOps.js.
//
// campaigns/<cid>/pins/<mapId>/<id> = {kind, title, text, x, y, at, npc?}
//   npc: the id of the NPC it is stuck to. It goes where that one goes; without
//   that NPC on the map it is back at x, y.
// Kept apart from maps/<mapId>, which every player's browser loads, and only
// the DM's browser ever reads it: a player is not even sent that there are pins.

export const KINDS = [
  { id: 'trap', label: 'Trap', icon: '⚠️', color: '#d9534f' },
  { id: 'loot', label: 'Loot', icon: '💰', color: '#c9942e' },
  { id: 'npc', label: 'What an NPC knows', icon: '💬', color: '#4a86c9' },
  { id: 'note', label: 'Note', icon: '📝', color: '#7d6bb0' },
];
export const kindOf = id => KINDS.find(k => k.id === id) || KINDS.at(-1);

export const TITLE_MAX = 60;
export const TEXT_MAX = 2000;
const TIP_MAX = 280; // letters of the note shown on hover

// What was typed, tidied up. Without a title it is called after its kind.
export const cleanPin = ({ kind, title, text }) => ({
  kind: kindOf(kind).id,
  title: String(title ?? '').trim().slice(0, TITLE_MAX) || kindOf(kind).label,
  text: String(text ?? '').trim().slice(0, TEXT_MAX),
});

// One room's pins, in the order they were made.
export const pinList = all => Object.entries(all || {})
  .map(([id, p]) => ({ id, ...p }))
  .sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));

export const shortText = text => {
  const t = String(text ?? '');
  return t.length > TIP_MAX ? `${t.slice(0, TIP_MAX).trimEnd()}…` : t;
};

const sideOf = (m, cell) => (Number(m.size) || 1) * cell;

// The NPC under a point (the nearest middle when they overlap), or null.
export function npcAt(p, monsters, cell) {
  let best = null, nearest = Infinity;
  for (const [id, m] of Object.entries(monsters || {})) {
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (d <= sideOf(m, cell) / 2 && d < nearest) { best = id; nearest = d; }
  }
  return best;
}

// Where each pin's point is → {<id>: {x, y, npc}}, npc: the one it is on now, or
// null. Those on an NPC stand side by side along its top edge, from the right.
export function pinPlaces(list, monsters, cell) {
  const places = {}, on = {};
  for (const p of list) {
    const m = p.npc && monsters?.[p.npc];
    if (!m) { places[p.id] = { x: Number(p.x) || 0, y: Number(p.y) || 0, npc: null }; continue; }
    const n = on[p.npc] = (on[p.npc] ?? -1) + 1, side = sideOf(m, cell);
    places[p.id] = { x: m.x + side * 0.34 - n * cell * 0.4, y: m.y - side * 0.3, npc: p.npc };
  }
  return places;
}
