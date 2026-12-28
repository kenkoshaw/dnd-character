// Reads and writes lingering spells (spells.js). For the DM only: players
// see them on the map. Some were placed by players, who could do so at first.
import * as store from './store.js';
import { ctx } from './campaign.js';
import { newId } from './accounts.js';
import { clockNow, newCondition } from './conditions.js';
import { spellsIn, onOpenGround, goneUpdates, clockUpdates } from './spells.js';

const isDm = () => ctx.role?.kind === 'dm';
const listPath = charId => (charId ? `characters/${charId}/spells` : `maps/${ctx.viewMapId}/spells`);
const pathOf = s => `campaigns/${ctx.cid}/${listPath(s.charId)}/${s.id}`;

const spellsAt = battle => (ctx.viewMapId ? spellsIn(ctx.viewMapId, { stored: ctx.mapSpells, characters: ctx.characters, battle }) : []);
// Those in the room on screen that this person may know of: a player's window
// leaves out one that is wholly under fog.
export const roomSpells = () => (ctx.grid ? spellsAt(ctx.battle)
  .filter(s => isDm() || onOpenGround(s, ctx.revealed, ctx.grid)) : []);

// {rounds, clock} as stored; null takes one away.
function lasting(rounds) {
  const { rounds: n = null, clock = null } = newCondition(rounds, ctx.battle?.mapId === ctx.viewMapId ? clockNow(ctx.battle) : null);
  return { rounds: n, clock };
}

// spell: {name, look, shape, size, x, y, …}; rounds: how long, null for "until ended".
export function addSpell(spell, rounds) {
  return store.patch(`campaigns/${ctx.cid}/${listPath(null)}`, {
    ...goneUpdates(ctx.mapSpells, ctx.battle),
    [newId()]: { ...spell, ...lasting(rounds), at: store.serverNow() },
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

// "Web has ended.", as the battle moved on: only the DM hears it.
export function endedSpellText(before, after) {
  if (!isDm()) return '';
  const still = new Set(spellsAt(after).map(s => s.id));
  return spellsAt(before).filter(s => !still.has(s.id)).map(s => `${s.name} has ended.`).join(' ');
}
