// Changes to a monster on the map, by the DM's browser: health and death. The undo is
// recorded before the write is confirmed, so a quick Ctrl+Z finds it.
import * as store from './store.js';
import { sessionId } from './session.js';
import { ctx, toast } from './campaign.js';
import { recordMove } from './moves.js';
import { changeHp } from './hp.js';
import { DEATH_LIFETIME_MS } from './fx/effects.js';

const monsterPath = (mapId, id) => `campaigns/${ctx.cid}/maps/${mapId}/monsters/${id}`;
const nameOf = m => ctx.monsterLib?.[m.libRef]?.label || 'NPC';

// Does an NPC die by itself at 0 health? The DM's setting, on unless turned off.
export const autoDeath = () => ctx.meta?.autoDeath !== false;

// Also of a room that isn't the one on screen.
const monsterIn = (mapId, id) => (mapId === ctx.viewMapId ? ctx.monsterData?.[id] : store.readOnce(monsterPath(mapId, id)));

// change: points, negative for damage. At 0 it dies, or stays there until the
// DM kills it (autoDeath).
export async function changeMonsterHp(id, change, mapId = ctx.viewMapId) {
  const m = await monsterIn(mapId, id);
  if (!m) return;
  const hp = changeHp(m.hp, change);
  if (hp.cur === 0 && autoDeath()) { await killMonster(id, mapId); return; }
  const written = store.write(`${monsterPath(mapId, id)}/hp`, hp);
  recordMove({ kind: 'restore', path: `${monsterPath(mapId, id)}/hp`, needs: `${monsterPath(mapId, id)}/libRef`, value: m.hp, label: `the HP change of ${nameOf(m)}` });
  await written;
  if (hp.cur === 0 && change < 0) toast(`${nameOf(m)} is at 0 health. It stays until you kill it.`);
}

// Takes the token off the map. Everyone looking at the room sees it die
// (fxLayer.js), and Ctrl/⌘+Z brings it back as it was before the blow.
export async function killMonster(id, mapId = ctx.viewMapId) {
  const m = await monsterIn(mapId, id);
  if (!m) return;
  store.pushExpiring(`campaigns/${ctx.cid}/fx`, {
    kind: 'death', sid: sessionId, mapId, x: m.x, y: m.y, size: m.size || 1, libRef: m.libRef, by: ctx.uid, at: store.serverNow(),
  }, DEATH_LIFETIME_MS).catch(err => toast(err.message));
  const written = store.del(monsterPath(mapId, id));
  recordMove({ kind: 'restore', path: monsterPath(mapId, id), needs: `campaigns/${ctx.cid}/maps/${mapId}/grid`, value: m, label: `the death of ${nameOf(m)}` });
  await written;
  toast(`${nameOf(m)} is dead. Ctrl+Z (⌘Z) brings it back.`);
}
