// Rooms (tabs) — pure logic. No DOM, no Firebase.
// A room is a map (maps/<mapId>); campaigns/<cid>/rooms/<mapId> is its small
// index entry {name, unlocked, order, atmosphere?}, so the tab bar never downloads images.
// Campaigns made before rooms have no index: their legacy activeMapId is the
// one room, unlocked, until the DM's browser writes the index.

// Index → [{id, name, unlocked, order}], sorted by order then name.
export function roomList(index, legacyActiveId) {
  if (!index) {
    return legacyActiveId ? [{ id: legacyActiveId, name: 'Map', unlocked: true, order: 0 }] : [];
  }
  return Object.entries(index)
    .map(([id, r]) => ({
      id,
      name: r?.name || 'Room',
      unlocked: Boolean(r?.unlocked),
      order: Number.isFinite(r?.order) ? r.order : Infinity,
      ...(r?.atmosphere && { atmosphere: r.atmosphere }), // atmosphere.js
    }))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

// The ids this role may see as tabs, in tab order.
export function visibleRoomIds(list, isDm) {
  return list.filter(r => isDm || r.unlocked).map(r => r.id);
}

// The room a character is in. Characters made before rooms have no `room`:
// they are in the fallback (the legacy active map, else the first open room).
export function roomOf(character, fallbackRoom) {
  return character?.room || fallbackRoom || null;
}

// Which tab this browser should show.
// - Your character just changed room (Move here, undo, DM move): follow it.
// - Otherwise keep the current tab while it is still visible.
// - Otherwise: DM → last viewed tab; player → their character's room; then the first tab.
export function pickView({ isDm, visibleIds, current, charRoom, prevCharRoom, lastViewed }) {
  const ok = id => id != null && visibleIds.includes(id);
  if (!isDm && charRoom !== prevCharRoom && ok(charRoom)) return charRoom;
  if (ok(current)) return current;
  if (isDm && ok(lastViewed)) return lastViewed;
  if (!isDm && ok(charRoom)) return charRoom;
  return visibleIds[0] ?? null;
}

// Room for characters with no `room` yet: the legacy active map while it
// still exists, else the first unlocked room.
export function fallbackRoomId(list, legacyActiveId) {
  if (legacyActiveId && list.some(r => r.id === legacyActiveId)) return legacyActiveId;
  return list.find(r => r.unlocked)?.id ?? null;
}

// Can this role put a character on this square? Everyone: on the map
// (inMap). Players: open room, revealed square, and no wall in the way
// (pathBlocked: the character is in this room and can't walk there). To a
// player off the map reads the same as hidden, or it would tell them where
// the map ends.
export function canMoveHere({ isDm, unlocked, revealed, key, inMap = true, pathBlocked = false }) {
  if (isDm) return inMap ? { ok: true } : { ok: false, reason: 'That spot is off the map' };
  if (!unlocked) return { ok: false, reason: 'That room was just locked' };
  if (!inMap || !revealed.has(key)) return { ok: false, reason: 'That square is hidden' };
  if (pathBlocked) return { ok: false, reason: 'A wall is in the way' };
  return { ok: true };
}

// One update on characters/<id>: enter `room` at (x, y). dark: the room, when it
// arrives where its player can't see yet (portals.js).
export function moveUpdate(room, x, y, dark = null) {
  return { room, dark, [`positions/${room}`]: { x, y } };
}

// Undo history for this browser's own moves (newest last, capped).
export function createUndoStack(max = 20) {
  const items = [];
  return {
    push(entry) { items.push(entry); if (items.length > max) items.shift(); },
    pop: () => items.pop() ?? null,
    clear() { items.length = 0; },
    get size() { return items.length; },
  };
}

// The write that undoes one move entry:
//   {kind:'char', id, before:{room, x, y, dark?: it couldn't see there}} | {kind:'monster', mapId, id, before:{x, y}}
export function undoWrite(cid, entry) {
  const { x, y, room, dark } = entry.before;
  if (entry.kind === 'char') {
    return { path: `campaigns/${cid}/characters/${entry.id}`, value: moveUpdate(room, x, y, dark ? room : null) };
  }
  return { path: `campaigns/${cid}/maps/${entry.mapId}/monsters/${entry.id}`, value: { x, y } };
}

// Tab drag-and-drop: move `fromId` to where `toId` is.
export function reorderIds(ids, fromId, toId) {
  const out = ids.filter(id => id !== fromId);
  const at = out.indexOf(toId);
  if (!ids.includes(fromId) || at < 0) return [...ids];
  out.splice(ids.indexOf(fromId) < ids.indexOf(toId) ? at + 1 : at, 0, fromId);
  return out;
}

// Multi-path update (relative to campaigns/<cid>) giving each room its position.
export function orderUpdates(ids) {
  return Object.fromEntries(ids.map((id, i) => [`rooms/${id}/order`, i]));
}

export function nextOrder(list) {
  const finite = list.map(r => r.order).filter(Number.isFinite);
  return finite.length ? Math.max(...finite) + 1 : 0;
}

// First-time index for a campaign made before rooms (maps = maps/ node).
export function indexFromMaps(maps, legacyActiveId) {
  const ids = Object.keys(maps || {}).sort((a, b) =>
    (a === legacyActiveId ? -1 : b === legacyActiveId ? 1 : 0)
    || String(maps[a]?.name).localeCompare(String(maps[b]?.name)));
  return Object.fromEntries(ids.map((id, i) => [id, {
    name: maps[id]?.name || 'Room',
    unlocked: id === legacyActiveId,
    order: i,
  }]));
}

// Keep a crop rectangle (image px) inside the image, whole pixels.
// null when either side is under minSide px (too small to be a room).
export function clampCrop(rect, imgW, imgH, minSide = 100) {
  const x = Math.max(0, Math.min(imgW, Math.round(Math.min(rect.x, rect.x + rect.w))));
  const y = Math.max(0, Math.min(imgH, Math.round(Math.min(rect.y, rect.y + rect.h))));
  const x2 = Math.max(0, Math.min(imgW, Math.round(Math.max(rect.x, rect.x + rect.w))));
  const y2 = Math.max(0, Math.min(imgH, Math.round(Math.max(rect.y, rect.y + rect.h))));
  if (x2 - x < minSide || y2 - y < minSide) return null;
  return { x, y, w: x2 - x, h: y2 - y };
}
