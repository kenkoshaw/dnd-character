// Carries out the push of an attack that hit. Players may not write monsters,
// so the campaign owner's browser does it: it sees every attack event, checks
// it, and moves the target. With the owner away, nothing is pushed. Typed
// damage works the same way (damageOps.js).
import { cameInDark } from './portals.js';
import * as store from './store.js';
import { ctx, fallbackRoom, toast } from './campaign.js';
import { roomOf } from './rooms.js';
import { recordMove } from './moves.js';
import { pushedTo } from './knockback.js';
import { FX_MAX_AGE_MS, eventPushes } from './attack.js';
import { effectScale } from './fx/catalogue.js';

const HIT_DELAY_MS = 450;
// Resolves about when the blow of an event lands.
export const blowLands = ev => new Promise(done => setTimeout(done, HIT_DELAY_MS / effectScale(ev.fxSpeed)));

// Resolves when it is done.
export async function applyPush(ev) {
  const pushes = eventPushes(ev);
  if (!pushes.length || !ctx.meta?.owner || ctx.meta.owner !== ctx.uid) return;
  if (!(store.serverNow() - ev.at <= FX_MAX_AGE_MS)) return;
  const cid = ctx.cid;
  await blowLands(ev);
  try {
    const written = [];
    // One by one, as each may stand in the next one's way. In the room on screen
    // this window knows at once where the last one went; elsewhere only once it is saved.
    for (const hit of pushes) {
      if (ctx.cid !== cid) break;
      const saved = await push(ev, hit);
      written.push(saved?.written);
      if (ev.mapId !== ctx.viewMapId) await saved?.written;
    }
    await Promise.all(written);
  } catch (err) { toast(err.message); }
}

// The room's grid, walls, size and monsters, also when it isn't the one on screen.
async function roomState(mapId) {
  if (mapId === ctx.viewMapId && ctx.grid) return { grid: ctx.grid, walls: ctx.walls, mapSize: ctx.mapSize, monsters: ctx.monsterData || {} };
  const base = `campaigns/${ctx.cid}/maps/${mapId}`;
  const [grid, walls, w, h, monsters] = await Promise.all(
    ['grid', 'walls', 'image/w', 'image/h', 'monsters'].map(p => store.readOnce(`${base}/${p}`)));
  return { grid, walls: new Set(Object.keys(walls || {})), mapSize: { w, h }, monsters: monsters || {} };
}

// hit: {kind, id, x, y}, one token it pushes and where that stood. → { written: a promise }, or nothing
async function push(ev, hit) {
  const { grid, walls, mapSize, monsters } = await roomState(ev.mapId);
  if (!grid) return;
  const chars = Object.entries(ctx.characters)
    .filter(([, ch]) => !ch.hidden && roomOf(ch, fallbackRoom()) === ev.mapId && ch.positions?.[ev.mapId])
    .map(([id, ch]) => ({ kind: 'char', id, name: ch.name, owner: ch.owner, ...ch.positions[ev.mapId], size: 1 }));
  const mons = Object.entries(monsters)
    .map(([id, m]) => ({ kind: 'monster', id, name: ctx.monsterLib?.[m.libRef]?.label || 'NPC', x: m.x, y: m.y, size: m.size || 1 }));
  const all = [...chars, ...mons];
  const target = all.find(t => t.kind === hit.kind && t.id === hit.id);
  // Moved since the shot: pushed already (a second window of mine), or gone.
  if (!target || Math.hypot(target.x - hit.x, target.y - hit.y) > 1) return;
  // A player pushes monsters only, from where their own character stands.
  if (ev.by !== ctx.uid && !(target.kind === 'monster'
    && chars.some(c => c.owner === ev.by && Math.hypot(c.x - ev.from.x, c.y - ev.from.y) < grid.cellPx))) return;

  const to = pushedTo({
    from: ev.from, target, ft: ev.push, grid, mapSize, walls,
    others: all.filter(t => t !== target && !(Math.abs(t.x - ev.from.x) < 1 && Math.abs(t.y - ev.from.y) < 1)),
  });
  if (!to.ft) return;
  const written = store.patch(target.kind === 'char'
    ? `campaigns/${ctx.cid}/characters/${target.id}/positions/${ev.mapId}`
    : `campaigns/${ctx.cid}/maps/${ev.mapId}/monsters/${target.id}`, { x: to.x, y: to.y });
  const before = { x: target.x, y: target.y };
  recordMove(target.kind === 'char'
    ? { kind: 'char', id: target.id, label: target.name, before: { room: ev.mapId, dark: cameInDark(ctx.characters[target.id], ev.mapId), ...before } }
    : { kind: 'monster', mapId: ev.mapId, id: target.id, label: target.name, before });
  return { written };
}
