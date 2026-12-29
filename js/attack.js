// Aiming and firing an attack. Pure: no DOM, no Firebase.
// Spaces as in geometry.js: world px, grid = { cellPx, offX, offY }.
// An attack is { key, name, range, long, ... } with range and long in feet;
// a target circle is { kind: 'char'|'monster', id, x, y, r }.
import { cellOf, cellKey } from './geometry.js';
import { castRay, cutToPicture } from './walls.js';
import { placeArea, caughtInArea, cleanArea, direction, fromSelf, sameArea } from './area.js';
import { roomOf } from './rooms.js';
import { currentEffect, defaultEffect, effectScale, isBuff } from './fx/catalogue.js';
import { isColor } from './fx/kit.js';
import { cleanPush } from './knockback.js';
import { isSavedSound } from './fx/sounds.js';
import { typedPoints } from './hp.js';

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
// 5 ft each, diagonals included. extraCells is taken off for a big attacker and
// a big target (centre to centre becomes nearest square to nearest square).
export function distFt(a, b, cellPx, extraCells = 0) {
  const cells = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / cellPx - extraCells;
  return Math.max(0, Math.round(cells)) * 5;
}

// ---- who can be hit ----

// Monsters. For a player: those whose centre square they can see (the token
// layer hides the rest). revealed null (the DM): all. Radius = half the token's side.
export function visibleMonsterTargets(monsters, library, grid, revealed) {
  const out = [];
  for (const [id, m] of Object.entries(monsters || {})) {
    if (!library?.[m.libRef]) continue; // not drawn without a library entry
    const c = cellOf(m.x, m.y, grid);
    if (revealed && !revealed.has(cellKey(c.col, c.row))) continue;
    out.push({ kind: 'monster', id, x: m.x, y: m.y, r: grid.cellPx * (m.size || 1) / 2 });
  }
  return out;
}

// Characters that are shown in this room (not hidden). Fog does not matter:
// everyone sees every character.
export function characterTargets(characters, mapId, fallbackRoom, grid) {
  const out = [];
  for (const [id, ch] of Object.entries(characters || {})) {
    if (ch.hidden || roomOf(ch, fallbackRoom) !== mapId) continue;
    const pos = ch.positions?.[mapId];
    if (pos) out.push({ kind: 'char', id, x: pos.x, y: pos.y, r: grid.cellPx * CHAR_RADIUS });
  }
  return out;
}

// What can stop the shot. Foes always do. Friends (a player's fellow characters,
// a monster's fellow monsters) only when the pointer is on them, so that you
// can shoot past the ones in front of you.
export function inTheWay(foes, friends, pointer) {
  return [...foes, ...friends.filter(t => Math.hypot(pointer.x - t.x, pointer.y - t.y) <= t.r)];
}

// Is this meant for your own side? The sheet says so, or the effect is a buff.
export const helps = (attack, effect) => Boolean(attack?.help) || isBuff(effect);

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

// From p towards q, by at most `step`.
function toward(p, q, step) {
  const d = Math.hypot(q.x - p.x, q.y - p.y), t = d > step ? step / d : 1;
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

// Where an aimed attack ends up.
//   from       attacker centre
//   pointer    world point the pointer is at: it gives the direction, not the distance
//   attack     { range, long } feet
//   toPointer  it goes to the pointer and no further, for one that is put on a spot
//   extraCells how much bigger than one square the attacker is (see reachPx)
//   walls, isOpen, targets   as castRay (isOpen omitted → fog ignored)
//   mapSize    {w, h}, optional: it ends at the map's edge as at fog
// → { end, landing, solidEnd, target: {kind, id} | null, stoppedBy, ft, longRange }
//   end       the line's end: its furthest reach, cut short by a wall, fog or
//             the first target
//   landing   where the effect lands: on the target's body rather than its
//             edge, else at end (a hair before a wall)
//   solidEnd  where the solid part of the line stops (normal range); end is
//             past it when the line also has a dashed part (long range)
//   ft        distance shown: to the target's nearest square, else to the end
//   longRange true when ft is past the normal range (needs a long range)
export function computeAim({ from, pointer, attack, toPointer = false, extraCells = 0, grid, walls, isOpen, mapSize = null, targets = [] }) {
  const dx = pointer.x - from.x, dy = pointer.y - from.y;
  const len = Math.hypot(dx, dy);
  const range = Number(attack?.range) || 5;
  const furthest = reachPx(maxRangeFt(attack), dx, dy, grid.cellPx, extraCells);
  const normal = reachPx(range, dx, dy, grid.cellPx, extraCells);
  const to = len > 0 && (!toPointer || len > furthest) ? { x: from.x + dx / len * furthest, y: from.y + dy / len * furthest } : { x: pointer.x, y: pointer.y };
  const ray = castRay(from, mapSize ? cutToPicture(from, to, mapSize) : to, { walls, grid, isOpen, targets });
  const hit = ray.hitId === null ? null : targets.find(t => t.id === ray.hitId) || null;
  const landing = hit ? toward(ray.end, hit, grid.cellPx / 2) : ray.stoppedBy === 'wall' ? toward(ray.end, from, grid.cellPx / 25) : ray.end;
  const hitExtra = hit ? Math.max(0, hit.r / grid.cellPx - 0.5) : 0; // as extraCells, for the target
  const ft = distFt(from, hit || ray.end, grid.cellPx, extraCells + hitExtra);
  const rayLen = Math.hypot(ray.end.x - from.x, ray.end.y - from.y);
  const solidEnd = rayLen > normal && len > 0
    ? { x: from.x + dx / len * normal, y: from.y + dy / len * normal }
    : ray.end;
  return {
    end: ray.end, landing, solidEnd, stoppedBy: ray.stoppedBy,
    target: hit ? { kind: hit.kind, id: hit.id } : null,
    ft, longRange: maxRangeFt(attack) > range && ft > range,
  };
}

// Where the drawn line leaves the attacker: at its token's edge, `radius` px from
// its centre. null when it ends before that, so there is no line to draw.
export function lineStart(from, end, radius) {
  const d = Math.hypot(end.x - from.x, end.y - from.y);
  return d > radius ? toward(from, end, radius) : null;
}

// The same for an attack that covers an area. Tokens don't stop it: it goes to
// the point aimed at, or starts at the attacker, and walls and fog still stop
// it. targets: everyone it could catch, the attacker too if it is not safe.
// → computeAim's result (no target), with `place` (area.js) and `caught`
export function computeAreaAim({ targets, ...aim }) {
  const { from, pointer, attack, extraCells = 0, grid, walls } = aim, { area } = attack;
  if (!fromSelf(area)) {
    const result = computeAim({ ...aim, toPointer: true });
    const place = placeArea(area, { from, at: result.landing, towards: pointer, extraCells, grid });
    return { ...result, place, caught: caughtInArea(place, { origin: result.landing, targets, walls, grid }) };
  }
  // Only the effect travels: to the far end, or just beside the attacker.
  const d = direction(from, pointer), len = grid.cellPx * (0.5 + extraCells + (area.shape === 'around' ? 0 : area.size / 5));
  const result = computeAim({ ...aim, toPointer: true, pointer: { x: from.x + d.x * len, y: from.y + d.y * len }, attack: { range: 2 * area.size + 10 } });
  const place = placeArea(area, { from, towards: pointer, extraCells, grid });
  return { ...result, longRange: false, place, caught: caughtInArea(place, { origin: from, targets, walls, grid }) };
}

// The same for something that helps: it goes past everyone to the token the
// pointer is on, which may be `self`, the attacker's own {kind, id, x, y, r}.
export function computeHelpAim({ self, targets, ...aim }) {
  const { from, pointer } = aim;
  if (Math.hypot(pointer.x - self.x, pointer.y - self.y) <= self.r)
    return { end: from, landing: from, solidEnd: from, stoppedBy: 'target', target: { kind: self.kind, id: self.id }, ft: 0, longRange: false };
  return computeAim({ ...aim, toPointer: true, targets: inTheWay([], targets, pointer) });
}

// ---- what to play ----

// The effect to fire: the player's saved choice, else the default for the attack.
export const chosenEffect = (saved, attack) => currentEffect(saved) ?? defaultEffect(attack);

// The colour, size and speed chosen for it. Only what differs from the effect's own.
export function chosenLook({ color, fxSize, fxSpeed } = {}) {
  const size = effectScale(fxSize), speed = effectScale(fxSpeed);
  return { ...(isColor(color) ? { color } : {}), ...(size !== 1 ? { fxSize: size } : {}), ...(speed !== 1 ? { fxSpeed: speed } : {}) };
}

// Where a character's are saved, each by the attack's key.
const LOOK_FIELDS = { color: 'attackColor', fxSize: 'attackSize', fxSpeed: 'attackSpeed' };
export const characterLook = (ch, key) => chosenLook(Object.fromEntries(Object.entries(LOOK_FIELDS).map(([name, field]) => [name, ch?.[field]?.[key]])));
// The writes that save them: null takes one away.
export function lookWrites(key, typed) {
  const look = chosenLook(typed);
  return Object.fromEntries(Object.entries(LOOK_FIELDS).map(([name, field]) => [`${field}/${key}`, look[name] ?? null]));
}

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isPoint = p => isNum(p?.x) && isNum(p?.y);
const round1 = v => Math.round(v * 10) / 10;
const point = p => ({ x: round1(p.x), y: round1(p.y) });

// The one record written for a shot. `by` only when signed in (rules need it
// once accounts exist). target: {kind, id} | null. push: feet the target is
// pushed, with targetAt, where it stood (pushOps.js). color, fxSize
// and fxSpeed: left out when they are the effect's own. lands: it hits something that is
// no token (a wall, or the ground for an area). wall: a wall stopped it. caught:
// everyone in the attack's area, as [{kind, id}], with x and y, where it stood,
// for those that are pushed. help: nobody is hurt, so nobody shakes. points:
// [{kind, id, n}], the damage typed for each token hit (healing, with help).
export function fxEvent({ sid, mapId, from, to, effect, color, fxSize, fxSpeed, target, lands = false, wall = false, caught = [], attackName, uid, at, push = 0, targetAt = null, help = false, points = [] }) {
  const ev = {
    sid, mapId, from: point(from), to: point(to), effect,
    targetKind: target ? target.kind : null, targetId: target ? target.id : null,
    attackName: String(attackName ?? ''), at,
  };
  if (uid) ev.by = uid;
  Object.assign(ev, chosenLook({ color, fxSize, fxSpeed }));
  if (help) ev.help = true;
  if (lands) ev.lands = true;
  if (wall) ev.wall = true;
  if (caught.length) ev.caught = caught.map(({ kind, id, x, y }) => ({ kind, id, ...(push && x !== undefined ? { x, y } : {}) }));
  if (target && push && targetAt) Object.assign(ev, { push: cleanPush(push), targetAt: { x: targetAt.x, y: targetAt.y } });
  else if (push && ev.caught?.some(isPoint)) ev.push = cleanPush(push);
  if (points.length) ev.points = points.map(({ kind, id, n }) => ({ kind, id, n }));
  return ev;
}

// Every token an event hits, as [{kind, id}]: its target, then the others.
export function eventHits(ev) {
  const all = [{ kind: ev.targetKind, id: ev.targetId }, ...Object.values(ev.caught || {})];
  return all.filter(t => t?.id != null).map(t => ({ kind: t.kind === 'monster' ? 'monster' : 'char', id: String(t.id) }));
}

// The tokens an event pushes, as [{kind, id, x, y}] (where they stood),
// furthest first, so that they don't stand in each other's way.
export function eventPushes(ev) {
  if (!(ev?.push > 0)) return [];
  const all = [{ kind: ev.targetKind, id: ev.targetId, ...ev.targetAt }, ...Object.values(ev.caught || {})];
  const far = t => Math.hypot(t.x - ev.from.x, t.y - ev.from.y);
  return all.filter(t => t.id != null && isPoint(t)).sort((a, b) => far(b) - far(a));
}

// What an event does to health, as [{kind, id, change}]: only to tokens it
// hits, once each, and nothing for 0 points.
export function eventHealth(ev) {
  const left = new Map(eventHits(ev).map(t => [`${t.kind}:${t.id}`, t]));
  return Object.values(ev.points || {}).flatMap(p => {
    const key = `${p?.kind}:${p?.id}`, t = left.get(key), n = typedPoints(p?.n);
    left.delete(key);
    return t && n ? [{ ...t, change: ev.help ? n : -n }] : [];
  });
}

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
export function skillEdit(sheet, { range, long, dice, sound, area }) {
  const r = cleanRange(range, long), roll = cleanDice(dice);
  if (!r) return null;
  return {
    ...(r.range !== sheet.range || r.long !== (sheet.long || null) ? r : {}),
    ...(roll !== cleanDice(sheet.dice) ? { dice: roll } : {}),
    ...(isSavedSound(sound) ? { sound } : {}),
    ...(area && !sameArea(area, sheet.area) ? { area: cleanArea(area) || { shape: 'none' } } : {}),
  };
}

// ---- monster attacks (stored on the library entry as attacks/<key>) ----

// Tidy a form's input into {name, range, long, effect, color?, fxSize?, fxSpeed?, push?, dice?, sound?, area?},
// or null when the name or range is missing. An area that starts at the
// attacker needs no range.
export function cleanMonsterAttack({ name, range, long, effect, color, fxSize, fxSpeed, push, dice, sound, area }) {
  const n = String(name ?? '').trim().slice(0, 40), covers = cleanArea(area);
  const r = cleanRange(range || (fromSelf(covers) ? covers.size : 0), long);
  if (!n || !r) return null;
  return {
    name: n, ...r, effect: chosenEffect(effect, { name: n, ...r }),
    ...chosenLook({ color, fxSize, fxSpeed }),
    ...(cleanPush(push) ? { push: cleanPush(push) } : {}),
    ...(cleanDice(dice) ? { dice: cleanDice(dice) } : {}),
    ...(isSavedSound(sound) ? { sound } : {}),
    ...(covers ? { area: covers } : {}),
  };
}

// A library entry's attacks as [{key, name, range, long, effect, color?, fxSize?, fxSpeed?, push?, dice?, sound?, area?}], oldest
// first (keys sort by creation time).
export function monsterAttackList(lib) {
  return Object.entries(lib?.attacks || {})
    .filter(([, a]) => a && a.name && Number(a.range) >= 5)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, a]) => ({ key, name: String(a.name), range: Number(a.range), long: Number(a.long) > Number(a.range) ? Number(a.long) : null, effect: a.effect, ...chosenLook(a),
      ...(cleanPush(a.push) ? { push: cleanPush(a.push) } : {}), ...(a.dice ? { dice: String(a.dice) } : {}), ...(a.sound ? { sound: a.sound } : {}), ...(cleanArea(a.area) ? { area: cleanArea(a.area) } : {}) }));
}

// Time-ordered, Firebase-safe key for a new attack.
export const newAttackKey = (now = Date.now(), rnd = Math.random) =>
  `a${now.toString(36)}${rnd().toString(36).slice(2, 5)}`;
