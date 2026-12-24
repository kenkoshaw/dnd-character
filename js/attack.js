// Aiming and firing an attack. Pure: no DOM, no Firebase.
// Spaces as in geometry.js: world px, grid = { cellPx, offX, offY }.
// An attack is { key, name, range, long, ... } with range and long in feet;
// a target circle is { kind: 'char'|'monster', id, x, y, r }.
import { cellOf, cellKey } from './geometry.js';
import { castRay } from './walls.js';
import { roomOf } from './rooms.js';
import { isEffectId, defaultEffect } from './fx/effects.js';
import { cleanPush } from './knockback.js';
import { isAttackSound } from './fx/sounds.js';

export const FX_LIFETIME_MS = 5000;  // the firer deletes its event after this long
export const FX_MAX_AGE_MS = 10000;  // events older than this are not played
const CHAR_RADIUS = 0.45;            // a character target, in squares

// How far (px) an attack reaches along the direction (dx, dy): range/5
// squares along the longer axis, so diagonals count as one square each
// (5 ft per square). extraCells widens the reach from the attacker's edge
// (a 2x2 monster reaches half a square further than a 1x1 one).
export function reachPx(rangeFt, dx, dy, cellPx, extraCells = 0) {
  const cells = rangeFt / 5 + extraCells;
  const longer = Math.max(Math.abs(dx), Math.abs(dy));
  return longer > 0 ? cells * cellPx * Math.hypot(dx, dy) / longer : cells * cellPx;
}

// The furthest the attack can reach, in feet: its long range, or its range.
export function maxRangeFt(attack) {
  const range = Number(attack?.range) || 5;
  return Number(attack?.long) > range ? Number(attack.long) : range;
}

// Distance in feet between two points as the table counts it: whole squares,
// 5 ft each, diagonals included. extraCells is taken off for a big attacker.
export function distFt(a, b, cellPx, extraCells = 0) {
  const cells = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / cellPx - extraCells;
  return Math.max(0, Math.round(cells)) * 5;
}

// ---- who can be hit ----

// A player's targets: monsters whose centre square they can see (the token
// layer hides the rest). Radius = half the token's side.
export function visibleMonsterTargets(monsters, library, grid, revealed) {
  const out = [];
  for (const [id, m] of Object.entries(monsters || {})) {
    if (!library?.[m.libRef]) continue; // not drawn without a library entry
    const c = cellOf(m.x, m.y, grid);
    if (!revealed.has(cellKey(c.col, c.row))) continue;
    out.push({ kind: 'monster', id, x: m.x, y: m.y, r: grid.cellPx * (m.size || 1) / 2 });
  }
  return out;
}

// A monster's targets: characters that are shown in this room (not hidden).
// Fog does not matter to the DM.
export function characterTargets(characters, mapId, fallbackRoom, grid) {
  const out = [];
  for (const [id, ch] of Object.entries(characters || {})) {
    if (ch.hidden || roomOf(ch, fallbackRoom) !== mapId) continue;
    const pos = ch.positions?.[mapId];
    if (pos) out.push({ kind: 'char', id, x: pos.x, y: pos.y, r: grid.cellPx * CHAR_RADIUS });
  }
  return out;
}

// ---- may I aim this? ----

// A message when the attacker can't aim now, else null.
//   role          ctx.role: {kind:'dm'} | {kind:'char', charId}
//   attacker      {kind:'char'|'monster', id}
//   attackerMap   the room the attacker is in, null when it has no place on a map
//   viewMapId     the room being looked at
export function aimProblem({ role, attacker, attackerMap, viewMapId }) {
  if (!role) return 'Pick a role first.';
  if (role.kind === 'char') {
    if (attacker?.kind !== 'char' || attacker.id !== role.charId) return 'You can only attack with your own character.';
  } else if (attacker?.kind !== 'monster') return 'The DM attacks with NPCs: click one.';
  if (!attackerMap) return 'That token is not on the map yet.';
  if (attackerMap !== viewMapId) return 'Your character is in another room. Open that room to attack.';
  return null;
}

// ---- aiming ----

// Where an aimed attack ends up.
//   from       attacker centre
//   pointer    world point the pointer is at
//   attack     { range, long } feet
//   extraCells how much bigger than one square the attacker is (see reachPx)
//   walls, isOpen, targets   as castRay (isOpen omitted → fog ignored)
// → { end, solidEnd, target: {kind, id} | null, stoppedBy, ft, longRange }
//   end       the line's end: the pointer, held at the furthest reach, then
//             cut short by a wall, fog or the first target
//   solidEnd  where the solid part of the line stops (normal range); end is
//             past it when the line also has a dashed part (long range)
//   ft        distance shown: to the target's centre, else to the end
//   longRange true when ft is past the normal range (needs a long range)
export function computeAim({ from, pointer, attack, extraCells = 0, grid, walls, isOpen, targets = [] }) {
  const dx = pointer.x - from.x, dy = pointer.y - from.y;
  const len = Math.hypot(dx, dy);
  const range = Number(attack?.range) || 5;
  const furthest = reachPx(maxRangeFt(attack), dx, dy, grid.cellPx, extraCells);
  const normal = reachPx(range, dx, dy, grid.cellPx, extraCells);
  const to = len > furthest ? { x: from.x + dx / len * furthest, y: from.y + dy / len * furthest } : { x: pointer.x, y: pointer.y };
  const ray = castRay(from, to, { walls, grid, isOpen, targets });
  const hit = ray.hitId === null ? null : targets.find(t => t.id === ray.hitId) || null;
  const ft = distFt(from, hit || ray.end, grid.cellPx, extraCells);
  const rayLen = Math.hypot(ray.end.x - from.x, ray.end.y - from.y);
  const solidEnd = rayLen > normal && len > 0
    ? { x: from.x + dx / len * normal, y: from.y + dy / len * normal }
    : ray.end;
  return {
    end: ray.end, solidEnd, stoppedBy: ray.stoppedBy,
    target: hit ? { kind: hit.kind, id: hit.id } : null,
    ft, longRange: maxRangeFt(attack) > range && ft > range,
  };
}

// ---- what to play ----

// The effect to fire: the player's saved choice, else the default for the attack.
export const chosenEffect = (saved, attack) => (isEffectId(saved) ? saved : defaultEffect(attack));

const round1 = v => Math.round(v * 10) / 10;
const point = p => ({ x: round1(p.x), y: round1(p.y) });

// The one record written for a shot. `by` only when signed in (rules need it
// once accounts exist). target: {kind, id} | null. push: feet the target is
// pushed, with targetAt, where it stood (pushOps.js). sound: the skill's own,
// left out when it goes with the effect.
export function fxEvent({ sid, mapId, from, to, effect, sound = null, target, attackName, uid, at, push = 0, targetAt = null }) {
  const ev = {
    sid, mapId, from: point(from), to: point(to), effect,
    targetKind: target ? target.kind : null, targetId: target ? target.id : null,
    attackName: String(attackName ?? ''), at,
  };
  if (uid) ev.by = uid;
  if (isAttackSound(sound)) ev.sound = sound;
  if (target && push && targetAt) Object.assign(ev, { push: cleanPush(push), targetAt: { x: targetAt.x, y: targetAt.y } });
  return ev;
}

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isPoint = p => isNum(p?.x) && isNum(p?.y);

// Should this browser play the event? Only for the room it is looking at,
// and only when it is recent and well formed.
export function playableEvent(ev, { now, viewMapId, maxAge = FX_MAX_AGE_MS }) {
  return Boolean(viewMapId) && ev?.mapId === viewMapId && isPoint(ev.from) && isPoint(ev.to)
    && isNum(ev.at) && now - ev.at <= maxAge;
}

// ---- what a person typed ----

// {range, long} in feet, or null without a range of at least 5. long is kept
// only when it is longer than range.
function cleanRange(range, long) {
  const r = Math.min(1000, Math.round(Number(range)));
  if (!(r >= 5)) return null;
  const l = Math.min(1000, Math.round(Number(long)));
  return { range: r, long: l > r ? l : null };
}

// A damage roll is only shown, never rolled, so any short text will do.
const cleanDice = dice => String(dice ?? '').trim().slice(0, 40);

// What to store for a character's skill edited on its card, or null when the
// range is no good. sheet: the attack without the player's changes. Only what
// differs from it is kept, so a resync still updates the rest.
export function skillEdit(sheet, { range, long, dice, sound }) {
  const r = cleanRange(range, long), roll = cleanDice(dice);
  if (!r) return null;
  return {
    ...(r.range !== sheet.range || r.long !== (sheet.long || null) ? r : {}),
    ...(roll !== (sheet.dice || '') ? { dice: roll } : {}),
    ...(isAttackSound(sound) ? { sound } : {}),
  };
}

// ---- monster attacks (stored on the library entry as attacks/<key>) ----

// Tidy a form's input into {name, range, long, effect, push?, dice?, sound?},
// or null when the name or range is missing.
export function cleanMonsterAttack({ name, range, long, effect, push, dice, sound }) {
  const n = String(name ?? '').trim().slice(0, 40);
  const r = cleanRange(range, long);
  if (!n || !r) return null;
  return {
    name: n, ...r, effect: isEffectId(effect) ? effect : defaultEffect({ name: n, ...r }),
    ...(cleanPush(push) ? { push: cleanPush(push) } : {}),
    ...(cleanDice(dice) ? { dice: cleanDice(dice) } : {}),
    ...(isAttackSound(sound) ? { sound } : {}),
  };
}

// A library entry's attacks as [{key, name, range, long, effect, push?, dice?, sound?}], oldest
// first (keys sort by creation time).
export function monsterAttackList(lib) {
  return Object.entries(lib?.attacks || {})
    .filter(([, a]) => a && a.name && Number(a.range) >= 5)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, a]) => ({ key, name: String(a.name), range: Number(a.range), long: Number(a.long) > Number(a.range) ? Number(a.long) : null, effect: a.effect,
      ...(cleanPush(a.push) ? { push: cleanPush(a.push) } : {}), ...(a.dice ? { dice: String(a.dice) } : {}), ...(a.sound ? { sound: a.sound } : {}) }));
}

// Time-ordered, Firebase-safe key for a new attack.
export const newAttackKey = (now = Date.now(), rnd = Math.random) =>
  `a${now.toString(36)}${rnd().toString(36).slice(2, 5)}`;
