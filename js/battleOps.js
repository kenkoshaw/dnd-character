// Battle mode writes and the questions the screens ask about it. The battle
// itself is ctx.battle (campaigns/<cid>/battle, see battle.js).
import * as store from './store.js';
import { ctx, fallbackRoom } from './campaign.js';
import { roomOf } from './rooms.js';
import { askConfirm } from './ui/ask.js';
import { cellOf, cellKey } from './geometry.js';
import { newId } from './accounts.js';
import { startCountdowns } from './conditionOps.js';
import { startHealth } from './healthReminder.js';
import { startSpellCountdowns } from './spellOps.js';
import {
  combatants, battleOrder, turnFor, nextTurn, parseKey, playerMove, monsterMove, walkSpeed,
} from './battle.js';

const path = () => `campaigns/${ctx.cid}/battle`;
const roomOfChar = ch => roomOf(ch, fallbackRoom());

// Everyone who would fight in the battle's room. Only right while this
// browser is looking at that room (ctx.monsterData is the viewed room's).
export const fighters = () => combatants({
  characters: ctx.characters, monsters: ctx.monsterData, library: ctx.monsterLib,
  mapId: ctx.battle?.mapId, roomOfChar,
});

// What battle mode lets this player's character do right now (battle.js playerMove).
export function myMove(charId) {
  const ch = ctx.characters[charId];
  return playerMove({ battle: ctx.battle, charId, charRoom: ch ? roomOfChar(ch) : null, speed: walkSpeed(ch) });
}

// The same for one of the DM's monsters in the room on screen.
export function monsterMoveNow(id) {
  const m = ctx.monsterData?.[id];
  if (!m) return { free: true };
  return monsterMove({ battle: ctx.battle, mapId: ctx.viewMapId, monster: { id, libRef: m.libRef }, lib: ctx.monsterLib?.[m.libRef] });
}

// Is a combatant still in the fight? A monster kind counts as present when
// this browser can't see the battle's room to check.
function isPresent(key) {
  const who = parseKey(key);
  if (who?.kind === 'char') {
    const ch = ctx.characters[who.id];
    return Boolean(ch && !ch.hidden && roomOfChar(ch) === ctx.battle.mapId);
  }
  if (ctx.viewMapId !== ctx.battle.mapId) return true;
  return Object.values(ctx.monsterData || {}).some(m => m?.libRef === who?.id);
}

// Can this player see a monster of that kind (one stands on a revealed square)?
export function monsterSeen(libRef) {
  if (!ctx.grid || ctx.viewMapId !== ctx.battle?.mapId) return false;
  return Object.values(ctx.monsterData || {}).some(m => {
    if (m?.libRef !== libRef) return false;
    const c = cellOf(m.x, m.y, ctx.grid);
    return ctx.revealed.has(cellKey(c.col, c.row));
  });
}

// ---- the Dungeon Master ----

export const startBattle = () =>
  store.write(path(), { id: newId(), mapId: ctx.viewMapId, phase: 'initiative' });

// Ends the battle once the Dungeon Master confirms.
export async function askEndBattle() {
  if (await askConfirm('End the battle? Everyone can move freely again.', { ok: 'End battle' })) await store.del(path());
}

// From initiative to turns: fixes the order and starts round 1, and with it the
// countdowns of conditions and lingering spells given a number of rounds beforehand.
// Everyone's health is kept, to tell afterwards whose changed.
export function beginTurns() {
  const order = battleOrder(fighters(), ctx.battle);
  if (!order.length) return Promise.reject(new Error('Nobody is in this room to fight.'));
  const begun = { phase: 'turns', order, turn: turnFor(order, 0, 1, 1), health: startHealth(ctx.characters) };
  const battle = { ...ctx.battle, ...begun };
  return store.patch(`campaigns/${ctx.cid}`, {
    ...Object.fromEntries(Object.entries(begun).map(([k, v]) => [`battle/${k}`, v])),
    ...startCountdowns(battle), ...startSpellCountdowns(battle),
  });
}

// ---- the DM, or the player whose character it is ----

// value: a whole number, or null to clear it.
export const setInitiative = ({ kind, id }, value) =>
  store.write(`${path()}/init/${kind === 'char' ? 'chars' : 'monsters'}/${id}`, value);

// Movement spent this turn, in feet (negative: an undone move gives it back).
// monsterId: each token of a monster kind has its own movement.
export function spendMove(ft, monsterId = null) {
  const t = ctx.battle?.turn;
  if (!t || !ft) return Promise.resolve();
  if (monsterId) return store.write(`${path()}/turn/moved/${monsterId}`, Math.max(0, (t.moved?.[monsterId] || 0) + ft));
  return store.write(`${path()}/turn/used`, Math.max(0, (t.used || 0) + ft));
}

export const dash = () => store.patch(`${path()}/turn`, { dashed: true });
export const confirmMove = () => store.patch(`${path()}/turn`, { confirmed: true });

// Passes the turn on. The DM can do this for anyone ("Next turn").
export function endTurn() {
  const next = nextTurn(ctx.battle, isPresent);
  return next ? store.write(`${path()}/turn`, next) : Promise.resolve();
}
