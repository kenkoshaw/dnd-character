// The health to set on D&D Beyond once a battle is over: Resync takes a
// character's health from the sheet, so a sheet left as it was would bring the
// old number back. Pure; ui/healthReminder.js shows it.
//
// As the turns begin, the battle keeps everyone's health (battle.health). A
// player's browser remembers their own as a note, so that they are still told
// when they were away as the battle ended:
//   { battle?: {id, start: {cur, temp, at}},   the battle being fought
//     set?: {cur, max, temp, at, temps} }      what to set, until it is done
// at: when the sheet was last read (ddb.syncedAt). temps: temporary points matter.
import { effective } from './ddb.js';

function healthOf(ch) {
  const eff = ch?.ddb?.hp ? effective(ch.ddb) : null;
  return eff?.hpMax == null ? null : { cur: eff.hpCur, max: eff.hpMax, temp: eff.hpTemp, at: ch.ddb.syncedAt ?? 0 };
}

// battle.health as the turns begin: {<charId>: {cur, temp, at}}, or null.
export function startHealth(characters) {
  const list = Object.entries(characters || {}).map(([id, ch]) => [id, healthOf(ch)]).filter(([, h]) => h)
    .map(([id, { cur, temp, at }]) => [id, { cur, temp, at }]);
  return list.length ? Object.fromEntries(list) : null;
}

const same = (a, b) => a.cur === b.cur && a.temp === b.temp;

// The note after a change to the battle or the character: call it with every one.
export function nextNote(note, battle, charId, ch) {
  const now = healthOf(ch);
  if (!now) return note; // not linked, or not loaded yet
  let { battle: fought, set } = note || {};
  if (fought && fought.id !== battle?.id) { // it is over
    if (!same(fought.start, now) || fought.start.at !== now.at) set = { ...now, temps: Boolean(fought.start.temp || now.temp) };
    fought = undefined;
  }
  if (set) {
    // Damage still landing, a correction by the DM: the number follows. After a
    // Resync the board shows the sheet's: done if that is right, else it stands.
    if (set.at === now.at) set = { ...now, temps: set.temps || now.temp > 0 };
    else if (same(set, now)) set = undefined;
  }
  const start = battle?.phase === 'turns' && battle.id ? battle.health?.[charId] : null;
  if (start && !fought) fought = { id: battle.id, start };
  return fought || set ? { ...(fought && { battle: fought }), ...(set && { set }) } : null;
}

// What to show now: {cur, max, temp (null: leave it out), undone}, or null.
// undone: the health a Resync brought back since.
export function reminder(note, battle, ch) {
  const now = healthOf(ch), set = note?.set;
  if (!set || !now || battle) return null;
  return { cur: set.cur, max: set.max, temp: set.temps ? set.temp : null, undone: set.at === now.at ? null : now.cur };
}
