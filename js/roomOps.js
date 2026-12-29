// Room (tab) writes for the DM: create, lock, rename, reorder, delete.
// Pure parts live in rooms.js; this file only talks to Firebase via store.
import * as store from './store.js';
import { processMapCanvas } from './imageUtil.js';
import { cellRect } from './geometry.js';
import { keepPicture } from './mapFeed.js';
import { storedAtmosphere } from './atmosphere.js';
import { endsElsewhere } from './portalOps.js';
import {
  roomList, roomOf, fallbackRoomId, nextOrder, orderUpdates, indexFromMaps, moveUpdate,
} from './rooms.js';

const NEW_GRID = { cellPx: 50, offX: 0, offY: 0, color: '#000000', opacity: 0.5, visible: false };

// Campaigns made before rooms: write the tab index once from maps/.
// Reads every map image once, so it only runs when the index is missing.
export async function ensureRoomIndex(cid) {
  if (await store.readOnce(`campaigns/${cid}/rooms`)) return;
  const [maps, legacy] = await Promise.all([
    store.readOnce(`campaigns/${cid}/maps`),
    store.readOnce(`campaigns/${cid}/activeMapId`),
  ]);
  const index = indexFromMaps(maps, legacy);
  if (Object.keys(index).length) await store.write(`campaigns/${cid}/rooms`, index);
}

// New room from a cropped canvas; returns its id. The map is written before
// its tab entry, so a tab never points at a missing image.
export async function createRoom(cid, canvas, name, { unlocked }) {
  await ensureRoomIndex(cid);
  const image = await processMapCanvas(canvas);
  const order = nextOrder(roomList(await store.readOnce(`campaigns/${cid}/rooms`), null));
  const mapId = crypto.randomUUID().replaceAll('-', '');
  await store.write(`campaigns/${cid}/maps/${mapId}`, { name, image, grid: { ...NEW_GRID } });
  await keepPicture(cid, mapId, image); // or it would be fetched back at once
  await store.write(`campaigns/${cid}/rooms/${mapId}`, { name, unlocked, order });
  return mapId;
}

export const setRoomUnlocked = (cid, id, unlocked) =>
  store.patch(`campaigns/${cid}/rooms/${id}`, { unlocked });

// a: from cleanAtmosphere (atmosphere.js)
export async function setRoomAtmosphere(cid, id, a) {
  await ensureRoomIndex(cid);
  await store.write(`campaigns/${cid}/rooms/${id}/atmosphere`, storedAtmosphere(a));
}

export const renameRoom = (cid, id, name) =>
  store.patch(`campaigns/${cid}`, { [`rooms/${id}/name`]: name, [`maps/${id}/name`]: name });

export const reorderRooms = (cid, ids) => store.patch(`campaigns/${cid}`, orderUpdates(ids));

// Delete a room. Characters in it move to the first other unlocked room's
// start tile. Returns a message for a toast; throws when there is nowhere to go.
export async function deleteRoom(cid, id) {
  const [index, legacy, chars] = await Promise.all([
    store.readOnce(`campaigns/${cid}/rooms`),
    store.readOnce(`campaigns/${cid}/activeMapId`),
    store.readOnce(`campaigns/${cid}/characters`),
  ]);
  const list = roomList(index, legacy);
  const fallback = fallbackRoomId(list, legacy);
  const inRoom = Object.keys(chars || {}).filter(c => roomOf(chars[c], fallback) === id);
  const target = list.find(r => r.unlocked && r.id !== id);
  const updates = { [`maps/${id}`]: null, [`rooms/${id}`]: null, [`reveals/${id}`]: null, [`pins/${id}`]: null };
  for (const c of Object.keys(chars || {})) {
    if (chars[c].positions?.[id]) updates[`characters/${c}/positions/${id}`] = null;
    for (const [s, spell] of Object.entries(chars[c].spells || {})) if (spell?.room === id) updates[`characters/${c}/spells/${s}`] = null;
  }
  for (const path of await endsElsewhere(cid, id)) updates[path.slice(`campaigns/${cid}/`.length)] = null;
  if (inRoom.length) {
    if (!target) throw new Error('Unlock another room first: the characters in this one need somewhere to go.');
    const [grid, tile] = await Promise.all([
      store.readOnce(`campaigns/${cid}/maps/${target.id}/grid`),
      store.readOnce(`campaigns/${cid}/maps/${target.id}/startTile`),
    ]);
    if (!grid || !tile) throw new Error(`Set a start tile in ${target.name} first (right-click its tab → Calibrate grid).`);
    const r = cellRect(tile.col, tile.row, grid);
    for (const c of inRoom) {
      for (const [k, v] of Object.entries(moveUpdate(target.id, r.x + r.w / 2, r.y + r.h / 2)))
        updates[`characters/${c}/${k}`] = v;
    }
  }
  await store.patch(`campaigns/${cid}`, updates);
  return inRoom.length
    ? `Room deleted. ${inRoom.length} character(s) moved to ${target.name}.`
    : 'Room deleted.';
}
