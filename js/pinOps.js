// Writes for the Dungeon Master's private pins (pins.js).
import * as store from './store.js';
import { ctx, toast } from './campaign.js';
import { recordMove } from './moves.js';
import { newId } from './accounts.js';
import { cleanPin, npcAt } from './pins.js';

const pathOf = (mapId, id) => `campaigns/${ctx.cid}/pins/${mapId}/${id}`;

// Put down at p in the room on screen: on an NPC it sticks to it.
const spot = p => ({ x: p.x, y: p.y, npc: npcAt(p, ctx.monsterData, ctx.grid.cellPx) });

// → [its id, the pin, the write]
export function addPin(kind, p) {
  const id = newId(), pin = { ...cleanPin({ kind }), ...spot(p), at: store.serverNow() };
  return [id, pin, store.write(pathOf(ctx.viewMapId, id), pin)];
}

export const movePin = (id, p) => store.patch(pathOf(ctx.viewMapId, id), spot(p));

export const savePinText = (mapId, id, typed) => store.patch(pathOf(mapId, id), cleanPin(typed));

export async function deletePin(mapId, { id, ...pin }) {
  const written = store.del(pathOf(mapId, id));
  recordMove({ kind: 'restore', path: pathOf(mapId, id), needs: `campaigns/${ctx.cid}/maps/${mapId}/grid`, value: pin, label: `deleting the pin ${pin.title}` });
  await written;
  toast(`${pin.title} is deleted. Ctrl+Z (⌘Z) brings it back.`);
}
