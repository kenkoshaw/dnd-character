// Battle mode: initiative, turn order and a movement budget per turn. Pure
// logic; battleOps.js does the reading and writing.
//
// campaigns/<cid>/battle = {
//   id,                            tells one battle from the next (conditions.js)
//   mapId,                         the room the fight is in
//   phase: 'initiative' | 'turns',
//   init: { chars: {<charId>: n}, monsters: {<libRef>: n} },   typed-in rolls
//   order: [{ key, name, init }],  set when the DM begins the turns
//   turn: { n, i, round, key, charId?, used, dashed, confirmed,
//           moved?: {<monsterId>: ft} },   on a monster kind's turn, per token
//   health: {<charId>: {…}},       as the turns began (healthReminder.js)
// }
// A combatant's key is 'c:<charId>' or 'm:<libRef>': every monster of one
// kind shares a turn. turn.n counts turns from 1 and never repeats.

export const charKey = id => `c:${id}`;
export const monsterKey = libRef => `m:${libRef}`;

// 'c:abc' → {kind: 'char', id: 'abc'}; null for anything else.
export function parseKey(key) {
  const kind = { c: 'char', m: 'monster' }[typeof key === 'string' && key[1] === ':' ? key[0] : ''];
  return kind && key.length > 2 ? { kind, id: key.slice(2) } : null;
}

export const INIT_MIN = -10;
export const INIT_MAX = 99;

// A typed initiative → a whole number in range, or null (blank or nonsense).
export function cleanInitiative(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= INIT_MIN && n <= INIT_MAX ? n : null;
}

// Who fights in room `mapId`: each character standing there that is not
// hidden, and each kind of monster with a token there. Characters first,
// then by name.
//   characters  ctx.characters; roomOfChar(ch) → the room a character is in
//   monsters    that room's monsters ({id: {libRef, …}}); library: monsterLibrary
export function combatants({ characters, monsters, library, mapId, roomOfChar }) {
  const list = [];
  for (const [id, ch] of Object.entries(characters || {})) {
    if (!ch || ch.hidden || roomOfChar(ch) !== mapId) continue;
    list.push({ key: charKey(id), kind: 'char', id, name: ch.name || 'Character' });
  }
  const kinds = new Set(Object.values(monsters || {}).map(m => m?.libRef).filter(Boolean));
  for (const libRef of kinds)
    list.push({ key: monsterKey(libRef), kind: 'monster', id: libRef, name: library?.[libRef]?.label || 'NPC' });
  const rank = c => (c.kind === 'char' ? 0 : 1);
  return list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

// The initiative typed for a combatant so far, or null.
export function initiativeOf(battle, { kind, id }) {
  const v = battle?.init?.[kind === 'char' ? 'chars' : 'monsters']?.[id];
  return typeof v === 'number' ? v : null;
}

// Turn order: highest initiative first; on a tie characters go before
// monsters, then by name. A missing roll counts as 0.
export function battleOrder(list, battle) {
  return list
    .map(c => ({ key: c.key, name: c.name, init: initiativeOf(battle, c) ?? 0 }))
    .sort((a, b) => b.init - a.init || a.key[0].localeCompare(b.key[0]) || a.name.localeCompare(b.name));
}

// A fresh turn for order[i].
export function turnFor(order, i, round, n) {
  const key = order[i].key;
  const who = parseKey(key);
  const turn = { n, i, round, key, used: 0, dashed: false, confirmed: false };
  if (who?.kind === 'char') turn.charId = who.id; // the rules let this character's player write the turn
  return turn;
}

// Is a battle being fought in room `mapId` (past initiative)?
export const isFighting = (battle, mapId) => Boolean(mapId && battle?.phase === 'turns' && battle.mapId === mapId);

// The turn after the current one. Combatants that are gone (isPresent(key)
// false: left the room, or the last monster of its kind was removed) are
// skipped. A new round starts when the order wraps.
export function nextTurn(battle, isPresent = () => true) {
  const order = battle?.order || [];
  const t = battle?.turn;
  if (!order.length || !t) return null;
  let i = t.i, round = t.round;
  for (let step = 0; step < order.length; step++) {
    i += 1;
    if (i >= order.length) { i = 0; round += 1; }
    if (isPresent(order[i].key)) return turnFor(order, i, round, t.n + 1);
  }
  return turnFor(order, t.i, t.round + 1, t.n + 1); // nobody else is left: the same one again
}

// Walk speed in feet of a character or a kind of monster (30 when it has none).
export const walkSpeed = who => (Number.isFinite(who?.speed) && who.speed >= 0 ? who.speed : 30);

// Movement this turn, in feet: Dash doubles the total.
export function moveBudget(turn, speed) {
  const total = speed * (turn?.dashed ? 2 : 1);
  const used = Number.isFinite(turn?.used) ? turn.used : 0;
  return { total, used, left: Math.max(0, total - used) };
}

// What battle mode lets a player do with their character right now (the DM
// may put a character anywhere at any time).
//   → { free: true }             no battle here, or the character is not in it
//   → { locked: true, reason }   may not move
//   → { left, n }                may move up to `left` feet, in turn number n
export function playerMove({ battle, charId, charRoom, speed }) {
  if (!battle || battle.mapId !== charRoom) return { free: true };
  if (battle.phase !== 'turns')
    return { locked: true, reason: 'A battle is starting: enter your initiative and wait for the Dungeon Master.' };
  const key = charKey(charId);
  if (!(battle.order || []).some(o => o.key === key)) return { free: true }; // arrived after the battle began
  const t = battle.turn;
  if (t?.key !== key) return { locked: true, reason: "It isn't your turn." };
  if (t.confirmed) return { locked: true, reason: 'You confirmed your move. Take your actions, then press End turn.' };
  return { left: moveBudget(t, speed).left, n: t.n };
}

// The same for one of the DM's monsters. Free outside a battle, while
// initiative is rolled, and for a kind that joined after the order was set.
//   monster { id, libRef }, lib: its library entry
export function monsterMove({ battle, mapId, monster, lib }) {
  if (!battle || battle.mapId !== mapId || battle.phase !== 'turns') return { free: true };
  const key = monsterKey(monster.libRef);
  if (!(battle.order || []).some(o => o.key === key)) return { free: true };
  const t = battle.turn;
  const name = lib?.label || 'This NPC';
  if (t?.key !== key) return { locked: true, reason: `It isn't ${name}'s turn. End the battle to move it freely.` };
  return { left: moveBudget({ ...t, used: t.moved?.[monster.id] }, walkSpeed(lib)).left, n: t.n };
}
