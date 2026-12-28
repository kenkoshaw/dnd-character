// Writes for prepared reveals, by the Dungeon Master's browser (reveals.js).
import * as store from './store.js';
import { ctx, toast } from './campaign.js';
import { recordMove } from './moves.js';
import { newId } from './accounts.js';
import { revealWrites } from './reveals.js';

const base = () => `campaigns/${ctx.cid}`;
const pathOf = (mapId, id) => `${base()}/reveals/${mapId}/${id}`;

export const saveReveal = (mapId, id, reveal, at) =>
  store.write(pathOf(mapId, id || newId()), { ...reveal, at: at ?? store.serverNow() });

export const deleteReveal = (mapId, id) => store.del(pathOf(mapId, id));

// Opens the squares and puts the NPCs on the map, in the room on screen.
// Ctrl/⌘+Z takes it all back, and it is ready again.
export async function runReveal(reveal) {
  const mapId = ctx.viewMapId;
  const { writes, undo } = revealWrites({ mapId, reveal, revealed: ctx.revealed, library: ctx.monsterLib });
  const written = store.patch(base(), writes);
  recordMove({
    kind: 'restore', needs: `${base()}/maps/${mapId}/grid`, label: `revealing ${reveal.name}`,
    values: Object.fromEntries(Object.entries(undo).map(([path, value]) => [`${base()}/${path}`, value])),
  });
  await written;
  const locked = ctx.rooms.some(r => r.id === mapId && !r.unlocked);
  toast(locked ? `${reveal.name} is revealed, but players see it only once you unlock this room.`
    : `Players see ${reveal.name} now. Ctrl+Z (⌘Z) takes it back.`);
}
