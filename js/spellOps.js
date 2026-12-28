// Reads and writes lingering spells (spells.js). The DM may change any of them,
// a player their own character's; the database rules say the same.
import * as store from './store.js';
import { ctx } from './campaign.js';
import { newId } from './accounts.js';
import { clockNow, newCondition } from './conditions.js';
import { spellsIn, onOpenGround, goneUpdates, clockUpdates } from './spells.js';

const isDm = () => ctx.role?.kind === 'dm';
const myChar = () => (ctx.role?.kind === 'char' ? ctx.role.charId : null);
const listPath = charId => (charId ? `characters/${charId}/spells` : `maps/${ctx.viewMapId}/spells`);
const pathOf = s => `campaigns/${ctx.cid}/${listPath(s.charId)}/${s.id}`;

export const mayChangeSpell = s => isDm() || (s.charId !== null && s.charId === myChar());

const spellsAt = battle => (ctx.viewMapId ? spellsIn(ctx.viewMapId, { stored: ctx.mapSpells, characters: ctx.characters, battle }) : []);
// Those in the room on screen that this person may know of. A player doesn't
// hear of one that is wholly under fog, unless it is their own.
export const roomSpells = () => (ctx.grid ? spellsAt(ctx.battle)
  .filter(s => isDm() || mayChangeSpell(s) || onOpenGround(s, ctx.revealed, ctx.grid)) : []);

// {rounds, clock} as stored; null takes one away.
function lasting(rounds) {
  const { rounds: n = null, clock = null } = newCondition(rounds, ctx.battle?.mapId === ctx.viewMapId ? clockNow(ctx.battle) : null);
  return { rounds: n, clock };
}

// spell: {name, look, shape, size, x, y, …}; rounds: how long, null for "until ended".
export function addSpell(spell, rounds) {
  const charId = myChar(), stored = charId ? ctx.characters[charId]?.spells : ctx.mapSpells;
  return store.patch(`campaigns/${ctx.cid}/${listPath(charId)}`, {
    ...goneUpdates(stored, ctx.battle, charId && ctx.rooms.map(r => r.id)),
    [newId()]: { ...spell, ...lasting(rounds), at: store.serverNow(), ...(charId ? { room: ctx.viewMapId } : {}) },
  });
}

export const moveSpell = (s, place) => store.patch(pathOf(s), place);
export const setSpellRounds = (s, rounds) => store.patch(pathOf(s), lasting(rounds));
export const endSpell = s => store.del(pathOf(s));

// For the DM, looking at the battle's room as its turns begin: what starts the
// countdowns that were waiting. Paths relative to the campaign.
export function startSpellCountdowns(battle) {
  const clock = clockNow(battle);
  const lists = Object.entries(ctx.characters || {}).map(([id, ch]) => [`characters/${id}/spells`, clockUpdates(ch.spells, clock, battle.mapId)]);
  if (ctx.viewMapId === battle.mapId) lists.push([`maps/${battle.mapId}/spells`, clockUpdates(ctx.mapSpells, clock)]);
  return Object.fromEntries(lists.flatMap(([path, updates]) => Object.entries(updates).map(([k, v]) => [`${path}/${k}`, v])));
}

// "Web has ended.", as the battle moved on: the DM hears it, and whoever cast it.
export function endedSpellText(before, after) {
  const still = new Set(spellsAt(after).map(s => s.id));
  return spellsAt(before).filter(s => !still.has(s.id) && mayChangeSpell(s)).map(s => `${s.name} has ended.`).join(' ');
}
