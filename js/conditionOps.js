// Reads and writes the conditions on tokens (conditions.js). The DM sets them on
// anyone, a player on their own character; the database rules say the same.
import * as store from './store.js';
import { ctx, fallbackRoom } from './campaign.js';
import { roomOf } from './rooms.js';
import { activeConditions, clockNow, newCondition, endedConditions, overUpdates, startUpdates } from './conditions.js';

const recordOf = who => (who.kind === 'char' ? ctx.characters?.[who.id] : ctx.monsterData?.[who.id]);
const roomPath = who => (who.kind === 'char' ? `characters/${who.id}` : `maps/${ctx.viewMapId}/monsters/${who.id}`);
const roomIdOf = who => (who.kind === 'char' ? roomOf(recordOf(who) || {}, fallbackRoom()) : ctx.viewMapId);

export const conditionsOf = who => activeConditions(recordOf(who)?.conditions, ctx.battle);
export const mayChange = who => ctx.role?.kind === 'dm' || (who.kind === 'char' && ctx.role?.kind === 'char' && ctx.role.charId === who.id);

// rounds: how long from this turn on, or null for "until removed".
export function setCondition(who, key, rounds = null) {
  const clock = ctx.battle?.mapId === roomIdOf(who) ? clockNow(ctx.battle) : null;
  return store.patch(`campaigns/${ctx.cid}/${roomPath(who)}/conditions`,
    { ...overUpdates(recordOf(who)?.conditions, ctx.battle), [key]: newCondition(rounds, clock) });
}

export const removeCondition = (who, key) => store.del(`campaigns/${ctx.cid}/${roomPath(who)}/conditions/${key}`);

// Everyone whose conditions this window knows: all characters, and the NPCs of the room on screen.
const everyone = () => [
  ...Object.entries(ctx.characters || {}).map(([id, ch]) => ({ who: { kind: 'char', id }, name: ch.name, stored: ch.conditions })),
  ...Object.entries(ctx.monsterData || {}).map(([id, m]) => ({ who: { kind: 'monster', id }, name: ctx.monsterLib?.[m.libRef]?.label || 'NPC', stored: m.conditions })),
];

// For the DM, looking at the battle's room as its turns begin: what starts the
// countdowns that were waiting. Paths relative to the campaign.
export function startCountdowns(battle) {
  const clock = clockNow(battle), updates = {};
  for (const { who, stored } of everyone()) {
    if (roomIdOf(who) !== battle.mapId) continue;
    for (const [key, value] of Object.entries(startUpdates(stored, clock))) updates[`${roomPath(who)}/conditions/${key}`] = value;
  }
  return updates;
}

// "Thorn is no longer stunned.", as the battle moved on. A player hears about
// their own character only.
export const endedText = (before, after) => everyone().filter(t => mayChange(t.who))
  .map(({ name, stored }) => [name, endedConditions(stored, before, after).map(c => c.label.toLowerCase())])
  .filter(([, ended]) => ended.length)
  .map(([name, ended]) => `${name} is no longer ${ended.join(' or ')}.`).join(' ');
