// The DM's changes to a monster on the map: health and death. The undo is
// recorded before the write is confirmed, so a quick Ctrl+Z finds it.
import * as store from './store.js';
import { sessionId } from './session.js';
import { ctx, toast } from './campaign.js';
import { recordMove } from './moves.js';
import { changeHp } from './hp.js';
import { DEATH_LIFETIME_MS } from './fx/effects.js';

const monsterPath = (mapId, id) => `campaigns/${ctx.cid}/maps/${mapId}/monsters/${id}`;
const nameOf = m => ctx.monsterLib?.[m.libRef]?.label || 'monster';

// change: points, negative for damage. At 0 it dies.
export async function changeMonsterHp(id, change) {
  const mapId = ctx.viewMapId;
  const m = ctx.monsterData?.[id];
  if (!m) return;
  const hp = changeHp(m.hp, change);
  if (hp.cur === 0) { await killMonster(id); return; }
  const written = store.write(`${monsterPath(mapId, id)}/hp`, hp);
  recordMove({ kind: 'restore', path: `${monsterPath(mapId, id)}/hp`, needs: `${monsterPath(mapId, id)}/libRef`, value: m.hp, label: `the HP change of ${nameOf(m)}` });
  await written;
}

// Takes the token off the map. Everyone looking at the room sees it die
// (fxLayer.js), and Ctrl/⌘+Z brings it back as it was before the blow.
export async function killMonster(id) {
  const mapId = ctx.viewMapId;
  const m = ctx.monsterData?.[id];
  if (!m) return;
  store.pushExpiring(`campaigns/${ctx.cid}/fx`, {
    kind: 'death', sid: sessionId, mapId, x: m.x, y: m.y, size: m.size || 1, libRef: m.libRef, by: ctx.uid, at: store.serverNow(),
  }, DEATH_LIFETIME_MS).catch(err => toast(err.message));
  const written = store.del(monsterPath(mapId, id));
  recordMove({ kind: 'restore', path: monsterPath(mapId, id), needs: `campaigns/${ctx.cid}/maps/${mapId}/grid`, value: m, label: `the death of ${nameOf(m)}` });
  await written;
  toast(`${nameOf(m)} is dead. Ctrl+Z (⌘Z) brings it back.`);
}
