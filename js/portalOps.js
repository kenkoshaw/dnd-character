// Portal writes (portals.js): the DM's pairs, and taking a token through one.
// Whoever moves the token writes it: a player their character, the DM an NPC.
import * as store from './store.js';
import { ctx, toast, fallbackRoom } from './campaign.js';
import { newId } from './accounts.js';
import { roomOf, moveUpdate } from './rooms.js';
import { recordMove } from './moves.js';
import { cellOf, cellKey } from './geometry.js';
import { cellInMap, WINDOW } from './walls.js';
import { cleanPortals, pairRecords, otherEnd, otherWay, comesOutAt, cameInDark, isLit, freeTint } from './portals.js';

const keySet = v => new Set(Object.keys(v || {}));
const mapPath = (cid, mapId) => `campaigns/${cid}/maps/${mapId}`;
export const roomName = id => ctx.rooms.find(r => r.id === id)?.name || 'another room';

async function storedPortals(cid, mapId) {
  const [walls, portals] = await Promise.all(['walls', 'portals'].map(p => store.readOnce(`${mapPath(cid, mapId)}/${p}`)));
  return cleanPortals(portals, keySet(walls));
}
const portalsOf = mapId => (mapId === ctx.viewMapId ? ctx.portals : storedPortals(ctx.cid, mapId));

// ---- the Dungeon Master ----

// a, b: {mapId, key, side}. The wall is put up where there is none yet.
export async function linkPortals(a, b) {
  // The first end was only pointed at so far: its room may be gone by now.
  if (!await store.readOnce(`${mapPath(ctx.cid, a.mapId)}/grid`)) throw new Error('The room of the first portal is gone.');
  const near = await Promise.all([a.mapId, b.mapId].map(portalsOf));
  const [first, second] = pairRecords(newId(), a, b, { tint: freeTint(near.flatMap(m => [...m.values()])) });
  await store.multi({
    [`${mapPath(ctx.cid, a.mapId)}/walls/${a.key}`]: true, [`${mapPath(ctx.cid, a.mapId)}/portals/${a.key}`]: first,
    [`${mapPath(ctx.cid, b.mapId)}/walls/${b.key}`]: true, [`${mapPath(ctx.cid, b.mapId)}/portals/${b.key}`]: second,
  });
}

export const turnPortal = (mapId, { key, side }) => store.write(`${mapPath(ctx.cid, mapId)}/portals/${key}/side`, -side);

export async function setWay(mapId, portal, way) {
  const other = otherEnd(portal, mapId, await portalsOf(portal.to));
  await store.multi({
    [`${mapPath(ctx.cid, mapId)}/portals/${portal.key}/way`]: way,
    ...(other && { [`${mapPath(ctx.cid, portal.to)}/portals/${other.key}/way`]: otherWay(way) }),
  });
}

// What takes these portals of a room away with their other ends, whose walls
// stay as plain walls → { updates, before }: root paths with null, and with what was there.
async function removal(cid, mapId, portals) {
  const updates = {}, before = {}, rooms = new Map();
  const drop = (room, { key, ...record }) => {
    const path = `${mapPath(cid, room)}/portals/${key}`;
    updates[path] = null;
    before[path] = record;
  };
  for (const p of portals) {
    drop(mapId, p);
    if (!rooms.has(p.to)) rooms.set(p.to, await storedPortals(cid, p.to));
    const other = otherEnd(p, mapId, rooms.get(p.to));
    if (other) drop(p.to, other);
  }
  return { updates, before };
}

// Takes walls down in the room on screen, and the portals that are in them.
// all: every one of them, with the words that go with it.
export async function takeDown(mapId, keys, { walls = true, label = 'removing the portal' } = {}) {
  const { cid } = ctx;
  const { updates, before } = await removal(cid, mapId, keys.map(k => ctx.portals.get(k)).filter(Boolean));
  if (walls) for (const k of keys) {
    updates[`${mapPath(cid, mapId)}/walls/${k}`] = null;
    before[`${mapPath(cid, mapId)}/walls/${k}`] = ctx.windows.has(k) ? WINDOW : true;
  }
  const written = store.multi(updates);
  recordMove({ kind: 'restore', values: before, needs: `${mapPath(cid, mapId)}/grid`, label });
  await written;
}

// For deleting a room: the ends that other rooms have of its portals.
export async function endsElsewhere(cid, mapId) {
  const { updates } = await removal(cid, mapId, [...(await storedPortals(cid, mapId)).values()].filter(p => p.to !== mapId));
  return Object.keys(updates).filter(path => !path.startsWith(`${mapPath(cid, mapId)}/`));
}

// ---- going through ----

// The room a portal leads to, as far as coming out there needs it.
async function farRoom(mapId) {
  if (mapId === ctx.viewMapId) return {
    grid: ctx.grid, walls: ctx.walls, portals: ctx.portals, revealed: ctx.revealed, monsters: ctx.monsterData || {}, ...ctx.mapSize,
  };
  const [grid, walls, portals, fog, monsters, w, h] = await Promise.all(
    ['grid', 'walls', 'portals', 'fog', 'monsters', 'image/w', 'image/h'].map(p => store.readOnce(`${mapPath(ctx.cid, mapId)}/${p}`)));
  return { grid, walls: keySet(walls), portals: cleanPortals(portals, keySet(walls)), revealed: keySet(fog), monsters: monsters || {}, w, h };
}

// The token let go at a portal of room `mapId` comes out at the other end. It has been saved
// standing in front of this one. entry: its move for the undo list, not recorded yet.
export async function goThrough(portal, mapId, { charId, monsterId, entry }) {
  const { cid } = ctx;
  const monster = monsterId && { ...ctx.monsterData?.[monsterId] };
  try {
    const far = await farRoom(portal.to);
    const end = far.grid && otherEnd(portal, mapId, far.portals);
    if (ctx.cid !== cid) return;
    if (!end) { // half a pair: a plain wall
      if (entry) recordMove(entry);
      if (ctx.role?.kind === 'dm') toast('The other end of this portal is missing. Remove it and place the pair again.');
      return;
    }
    const taken = new Set([
      ...Object.entries(ctx.characters).filter(([id, ch]) => id !== charId && !ch.hidden && roomOf(ch, fallbackRoom()) === portal.to)
        .map(([, ch]) => ch.positions?.[portal.to]),
      ...Object.entries(far.monsters).filter(([id]) => id !== monsterId).map(([, m]) => m),
    ].filter(Boolean).map(p => { const c = cellOf(p.x, p.y, far.grid); return cellKey(c.col, c.row); }));
    const at = {
      ...comesOutAt(end, {
        grid: far.grid, walls: far.walls, taken, size: monster ? monster.size || 1 : 1,
        inMap: (col, row) => cellInMap(col, row, far.grid, far.w, far.h),
      }),
      hop: newId(), // it is there at once, without drifting across the map (tokenLayer.js)
    };
    if (charId) await sendCharacter(charId, portal.to, at, far, entry);
    else await sendMonster(monsterId, monster, mapId, portal.to, at, entry);
  } catch (err) { toast(err.message); }
}

// The DM sends a character through a portal of room `mapId`, from wherever it stands.
export function sendThrough(portal, mapId, charId) {
  const ch = ctx.characters[charId], room = roomOf(ch, fallbackRoom()), pos = ch?.positions?.[room];
  return goThrough(portal, mapId, { charId, entry: pos && { kind: 'char', id: charId, label: ch.name, before: { room, x: pos.x, y: pos.y, dark: cameInDark(ch, room) }, cost: 0 } });
}

async function sendCharacter(id, room, at, { grid, revealed }, entry) {
  const unlocked = Boolean(ctx.rooms.find(r => r.id === room)?.unlocked);
  const dark = !isLit({ unlocked, grid, revealed, pos: at });
  const written = store.patch(`campaigns/${ctx.cid}/characters/${id}`,
    { ...moveUpdate(room, at.x, at.y, dark ? room : null), [`positions/${room}`]: at });
  if (entry) recordMove(entry);
  await written;
}

async function sendMonster(id, monster, from, to, at, entry) {
  if (from === to) {
    const written = store.patch(`${mapPath(ctx.cid, from)}/monsters/${id}`, at);
    recordMove(entry);
    await written;
    return;
  }
  // To another room: with the DM's private pins that are stuck to it.
  const old = `${mapPath(ctx.cid, from)}/monsters/${id}`, now = `${mapPath(ctx.cid, to)}/monsters/${id}`;
  const updates = { [old]: null, [now]: { ...monster, ...at } };
  const before = { [now]: null, [old]: { ...monster, x: entry.before.x, y: entry.before.y } };
  for (const [pin, p] of Object.entries(await store.readOnce(`campaigns/${ctx.cid}/pins/${from}`) || {})) {
    if (p.npc !== id) continue;
    const [here, there] = [from, to].map(room => `campaigns/${ctx.cid}/pins/${room}/${pin}`);
    Object.assign(updates, { [here]: null, [there]: { ...p, x: at.x, y: at.y } });
    Object.assign(before, { [there]: null, [here]: p });
  }
  const written = store.multi(updates);
  recordMove({ kind: 'restore', values: before, needs: `${mapPath(ctx.cid, from)}/grid`, label: `the move of ${entry.label}` });
  await written;
  toast(`${entry.label} went through the portal to ${roomName(to)}.`);
}

// ---- waiting in the dark ----

// Follows whether my character, which came out in a locked room or under fog,
// can be seen by now. onChange runs when the answer may have changed.
export function createDarkWatch(onChange) {
  let room = null, unsubs = [], grid = null, revealed = null;
  const stop = () => { unsubs.forEach(u => u()); unsubs = []; room = grid = revealed = null; };
  function follow(next) {
    stop();
    room = next;
    let ready = false; // known values may arrive during the call itself
    const got = set => v => { set(v); if (ready) onChange(); };
    unsubs = [
      store.sub(`${mapPath(ctx.cid, next)}/grid`, got(v => { grid = v; })),
      store.sub(`${mapPath(ctx.cid, next)}/fog`, got(v => { revealed = keySet(v); })),
    ];
    ready = true;
  }
  return {
    stop,
    // → is this character of mine in the dark right now?
    check(charId, ch, charRoom) {
      if (!cameInDark(ch, charRoom)) { stop(); return false; }
      if (room !== charRoom) follow(charRoom);
      const unlocked = Boolean(ctx.rooms.find(r => r.id === charRoom)?.unlocked);
      if (!isLit({ unlocked, grid, revealed, pos: ch.positions?.[charRoom] })) return true;
      stop();
      const path = `campaigns/${ctx.cid}/characters/${charId}/dark`;
      queueMicrotask(() => store.del(path).catch(() => {})); // for good: fog painted there later is ordinary fog
      return false;
    },
  };
}
