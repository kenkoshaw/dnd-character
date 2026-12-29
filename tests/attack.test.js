import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reachPx, maxRangeFt, distFt, visibleMonsterTargets, characterTargets, aimProblem, computeAim, lineStart,
  chosenEffect, chosenLook, characterLook, lookWrites, inTheWay, computeHelpAim, helps, eventHits, eventHealth, fxEvent, playableEvent, cleanMonsterAttack, monsterAttackList, newAttackKey, skillEdit,
  FX_MAX_AGE_MS,
} from '../js/attack.js';

// Cell (col,row) spans x 10+50·col .. 60+50·col, y 20+50·row .. 70+50·row.
const grid = { cellPx: 50, offX: 10, offY: 20 };
const centre = (col, row) => ({ x: 10 + (col + 0.5) * 50, y: 20 + (row + 0.5) * 50 });
const near = (actual, expected, msg) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${msg || ''} expected ${expected}, got ${actual}`);

// ---- reach ----

test('reachPx: range/5 squares along the longer axis, diagonals count one square each', () => {
  near(reachPx(30, 1, 0, 50), 300, 'along x');
  near(reachPx(30, 0, -7, 50), 300, 'along y');
  near(reachPx(30, 1, 1, 50), 300 * Math.SQRT2, 'diagonal'); // (300, 300) = 6 squares on each axis
  near(reachPx(5, 2, 1, 50), 50 * Math.hypot(2, 1) / 2, 'between');
  near(reachPx(30, 0, 0, 50), 300, 'no direction');
});

test('reachPx: the end point of the reach is range/5 squares away on the longer axis', () => {
  for (const [dx, dy] of [[3, 1], [1, 4], [-2, -2], [5, -1]]) {
    const r = reachPx(60, dx, dy, 40);
    const len = Math.hypot(dx, dy);
    near(Math.max(Math.abs(dx / len * r), Math.abs(dy / len * r)), 12 * 40, `${dx},${dy}`);
  }
});

test('reachPx: extraCells widens the reach by whole squares from the edge', () => {
  near(reachPx(5, 1, 0, 50, 0.5), 75);
  near(reachPx(5, 1, 1, 50, 0.5), 75 * Math.SQRT2);
});

test('maxRangeFt: the long range when it is longer, else the range', () => {
  assert.equal(maxRangeFt({ range: 80, long: 320 }), 320);
  assert.equal(maxRangeFt({ range: 20, long: 20 }), 20);
  assert.equal(maxRangeFt({ range: 30, long: null }), 30);
  assert.equal(maxRangeFt({}), 5);
  assert.equal(maxRangeFt(null), 5);
});

test('distFt: whole squares at 5 ft each, diagonals included; big attackers measure from their edge', () => {
  assert.equal(distFt(centre(0, 0), centre(6, 0), 50), 30);
  assert.equal(distFt(centre(0, 0), centre(6, 6), 50), 30);
  assert.equal(distFt(centre(0, 0), centre(2, 5), 50), 25);
  assert.equal(distFt(centre(0, 0), { x: centre(0, 0).x + 60, y: centre(0, 0).y }, 50), 5);
  assert.equal(distFt(centre(0, 0), { x: centre(0, 0).x + 75, y: centre(0, 0).y }, 50, 0.5), 5); // 1.5 squares - half a square
});

// ---- targets ----

test('visibleMonsterTargets: revealed centre square only, radius half the side, no orphans', () => {
  const m = (col, row, size = 1, libRef = 'g') => ({ ...centre(col, row), size, libRef });
  const monsters = { a: m(1, 0), b: m(2, 0, 2), c: m(3, 0), d: m(4, 0, 0.5, 'gone'), e: m(5, 0) };
  const revealed = new Set(['1_0', '2_0', '4_0']); // c, e fogged
  const out = visibleMonsterTargets(monsters, { g: {} }, grid, revealed);
  assert.deepEqual(out.map(t => t.id), ['a', 'b']); // d has no library entry
  assert.deepEqual(out.map(t => t.r), [25, 50]);
  assert.equal(out[0].kind, 'monster');
});

test('characterTargets: not hidden, in this room, placed; radius 0.45 squares', () => {
  const at = (col, row, mapId = 'm1') => ({ [mapId]: centre(col, row) });
  const chars = {
    a: { positions: at(1, 1), room: 'm1' },
    hidden: { positions: at(2, 1), room: 'm1', hidden: true },
    other: { positions: at(3, 1, 'm2'), room: 'm2' },
    noRoom: { positions: at(4, 1) },              // no room yet -> the fallback room
    unplaced: { room: 'm1' },
  };
  const out = characterTargets(chars, 'm1', 'm1', grid);
  assert.deepEqual(out.map(t => t.id), ['a', 'noRoom']);
  near(out[0].r, 22.5);
  assert.equal(out[0].kind, 'char');
  assert.deepEqual(characterTargets(chars, 'm1', 'm2', grid).map(t => t.id), ['a']);
});

// ---- may I aim this? ----

test('aimProblem: players only their own character, in the viewed room; DM only monsters', () => {
  const me = { kind: 'char', id: 'c1' };
  const player = { kind: 'char', charId: 'c1' };
  const ok = { role: player, attacker: me, attackerMap: 'm1', viewMapId: 'm1' };
  assert.equal(aimProblem(ok), null);
  assert.match(aimProblem({ ...ok, role: null }), /role/);
  assert.match(aimProblem({ ...ok, attacker: { kind: 'char', id: 'c2' } }), /own character/);
  assert.match(aimProblem({ ...ok, attacker: { kind: 'monster', id: 'x' } }), /own character/);
  assert.match(aimProblem({ ...ok, attackerMap: 'm2' }), /another room/);
  assert.match(aimProblem({ ...ok, attackerMap: null }), /not on the map/);
  const dm = { role: { kind: 'dm' }, attacker: { kind: 'monster', id: 'x' }, attackerMap: 'm1', viewMapId: 'm1' };
  assert.equal(aimProblem(dm), null);
  assert.match(aimProblem({ ...dm, attacker: me }), /NPCs/);
  assert.match(aimProblem({ ...dm, attackerMap: 'm2' }), /another room/);
});

// ---- aiming ----

test('computeAim: the mouse gives the direction only; the line runs its full reach', () => {
  const from = centre(0, 0);
  for (const attack of [{ range: 30, long: null }, { range: 20, long: 60 }]) {
    const [near, far] = [{ x: from.x + 3, y: from.y + 1 }, { x: from.x + 3000, y: from.y + 1000 }].map(pointer => computeAim({ from, pointer, attack, grid }));
    assert.ok(Math.hypot(near.end.x - far.end.x, near.end.y - far.end.y) < 0.01);
    assert.equal(near.ft, attack.long || attack.range);
  }
  const foe = { kind: 'monster', id: 'm', ...centre(5, 0), r: 25 };
  assert.equal(computeAim({ from, pointer: centre(1, 0), attack: { range: 30 }, grid, targets: [foe] }).target.id, 'm');
});

test('computeAim: the edge of the map ends it where fog would', () => {
  const from = centre(0, 0), edge = grid.offX + 5 * grid.cellPx, size = { w: edge, h: 1000 };
  const aim = more => computeAim({ from, pointer: centre(2, 1), attack: { range: 600 }, grid, ...more });
  const map = aim({ mapSize: size }), fog = aim({ isOpen: col => col < 5 });
  near(map.end.x, edge);
  for (const at of ['end', 'landing']) for (const axis of ['x', 'y']) near(map[at][axis], fog[at][axis]);
  assert.equal(map.ft, fog.ft);
});

test('computeAim toPointer: inside range, nothing in the way -> the line ends at the pointer', () => {
  const from = centre(0, 0);
  const r = computeAim({ from, pointer: centre(3, 0), toPointer: true, attack: { range: 30, long: null }, grid });
  assert.deepEqual(r.end, centre(3, 0));
  assert.equal(r.stoppedBy, 'range');
  assert.equal(r.target, null);
  assert.equal(r.ft, 15);
  assert.equal(r.longRange, false);
  assert.deepEqual(r.solidEnd, r.end);
});

test('computeAim: it ends at the longest reach; dashed part starts at the normal range', () => {
  const from = centre(0, 0);
  const attack = { range: 20, long: 60 };
  const far = computeAim({ from, pointer: { x: from.x + 5000, y: from.y }, attack, grid });
  near(far.end.x - from.x, 12 * 50, 'long range 60 ft = 12 squares');
  near(far.solidEnd.x - from.x, 4 * 50, 'normal range 20 ft = 4 squares');
  assert.equal(far.ft, 60);
  assert.equal(far.longRange, true);
  const diag = computeAim({ from, pointer: { x: from.x + 5000, y: from.y + 5000 }, attack, grid });
  near(diag.end.x - from.x, 12 * 50, 'diagonal: 12 squares on each axis');
  near(diag.end.y - from.y, 12 * 50);
  const inside = computeAim({ from, pointer: centre(3, 0), toPointer: true, attack, grid });
  assert.equal(inside.longRange, false);
  assert.deepEqual(inside.solidEnd, inside.end);
});

test('computeAim: without a long range the line stops at the normal range and is never "long"', () => {
  const from = centre(0, 0);
  const r = computeAim({ from, pointer: { x: from.x + 5000, y: from.y }, attack: { range: 30, long: null }, grid });
  near(r.end.x - from.x, 300);
  assert.equal(r.longRange, false);
  assert.deepEqual(r.solidEnd, r.end);
});

test('computeAim: the first target on the line is hit, at its border, and shows its centre distance', () => {
  const from = centre(0, 0);
  const targets = [
    { kind: 'monster', id: 'far', ...centre(6, 0), r: 25 },
    { kind: 'monster', id: 'near', ...centre(3, 0), r: 25 },
  ];
  const r = computeAim({ from, pointer: centre(8, 0), attack: { range: 60, long: null }, grid, targets });
  assert.deepEqual(r.target, { kind: 'monster', id: 'near' });
  assert.equal(r.stoppedBy, 'target');
  near(r.end.x, centre(3, 0).x - 25, 'contact point on the border');
  assert.equal(r.ft, 15);
});

test('computeAim: a wall stops the line before the target; fog stops it only when isOpen is given', () => {
  const from = centre(0, 0);
  const targets = [{ kind: 'monster', id: 'm', ...centre(4, 0), r: 25 }];
  const walls = new Set(['v_2_0']); // left edge of column 2, x = 110
  const behindWall = computeAim({ from, pointer: centre(5, 0), attack: { range: 60 }, grid, walls, targets });
  assert.equal(behindWall.stoppedBy, 'wall');
  assert.equal(behindWall.target, null);
  near(behindWall.end.x, 110);
  const revealed = new Set(['0_0', '1_0', '2_0']);
  const player = computeAim({ from, pointer: centre(5, 0), attack: { range: 60 }, grid, targets,
    isOpen: (c, r) => revealed.has(`${c}_${r}`) });
  assert.equal(player.stoppedBy, 'fog');
  assert.equal(player.target, null);
  near(player.end.x, 160, 'border of the first hidden square');
  const dm = computeAim({ from, pointer: centre(5, 0), attack: { range: 60 }, grid, targets });
  assert.equal(dm.stoppedBy, 'target'); // DM: fog ignored
});

test('computeAim: a big attacker reaches an adjacent target; the distance is from its edge', () => {
  const from = centre(2, 2);
  const target = { kind: 'char', id: 'p', x: from.x + 75, y: from.y, r: 22.5 }; // next to a 2x2 token: 1.5 squares centre to centre
  const small = computeAim({ from, pointer: target, attack: { range: 5 }, grid, targets: [target] });
  assert.equal(small.target, null, 'a 1x1 token with 5 ft cannot reach 1.5 squares');
  const big = computeAim({ from, pointer: target, attack: { range: 5 }, extraCells: 0.5, grid, targets: [target] });
  assert.deepEqual(big.target, { kind: 'char', id: 'p' }, '2x2 monster reaches the next square');
  assert.equal(big.ft, 5);
});

test('computeAim: pointer on the attacker itself does not throw', () => {
  const from = centre(1, 1);
  const r = computeAim({ from, pointer: from, attack: { range: 5 }, grid });
  assert.deepEqual(r.end, from);
  assert.equal(r.ft, 0);
});

// ---- effect and event ----

test('chosenEffect: the saved choice, else the default for the attack', () => {
  assert.equal(chosenEffect('fire-2', { name: 'Longbow', range: 150, long: 600 }), 'fire-2');
  assert.equal(chosenEffect('fireball', { name: 'Longbow', range: 150, long: 600 }), 'fire-2'); // saved before it was replaced
  assert.equal(chosenEffect(undefined, { name: 'Longbow', range: 150, long: 600 }), 'arrow-1');
  assert.equal(chosenEffect('not-an-effect', { name: 'Shortsword', range: 5 }), 'pierce-1');
  assert.equal(chosenEffect(null, { name: 'Unarmed Strike', range: 5 }), 'punch-1');
});

test('fxEvent: the shape written to campaigns/<cid>/fx, `by` only when signed in', () => {
  const base = {
    sid: 's1', mapId: 'm1', from: { x: 100.04, y: 200 }, to: { x: 300.26, y: 400 },
    effect: 'arrow-1', target: { kind: 'monster', id: 'mon1' }, attackName: 'Longbow', at: 1234,
  };
  assert.deepEqual(fxEvent(base), {
    sid: 's1', mapId: 'm1', from: { x: 100, y: 200 }, to: { x: 300.3, y: 400 },
    effect: 'arrow-1', targetKind: 'monster', targetId: 'mon1', attackName: 'Longbow', at: 1234,
  });
  assert.equal('by' in fxEvent(base), false);
  assert.equal('by' in fxEvent({ ...base, uid: '' }), false);
  assert.equal(fxEvent({ ...base, uid: 'u9' }).by, 'u9');
  const miss = fxEvent({ ...base, target: null });
  assert.equal(miss.targetId, null);
  assert.equal(miss.targetKind, null);
});

test('playableEvent: the viewed room, well formed, not older than 10 s', () => {
  const ev = { mapId: 'm1', from: { x: 1, y: 2 }, to: { x: 3, y: 4 }, at: 100000 };
  const opts = { now: 100000 + 2000, viewMapId: 'm1' };
  assert.equal(playableEvent(ev, opts), true);
  assert.equal(playableEvent(ev, { ...opts, now: 100000 + FX_MAX_AGE_MS }), true);
  assert.equal(playableEvent(ev, { ...opts, now: 100000 + FX_MAX_AGE_MS + 1 }), false);
  assert.equal(playableEvent(ev, { ...opts, viewMapId: 'm2' }), false);
  assert.equal(playableEvent(ev, { ...opts, viewMapId: null }), false);
  assert.equal(playableEvent({ ...ev, at: undefined }, opts), false);
  assert.equal(playableEvent({ ...ev, to: { x: 'a', y: 4 } }, opts), false);
  assert.equal(playableEvent({ ...ev, from: null }, opts), false);
  assert.equal(playableEvent(null, opts), false);
  assert.equal(playableEvent({ ...ev, at: 100000 + 60000 }, opts), true); // clock ahead of ours: still play
});

test('playableEvent: with `at` and `now` on the server clock, skewed local clocks do not hide a shot', () => {
  const ev = { mapId: 'm1', from: { x: 1, y: 2 }, to: { x: 3, y: 4 } };
  const server = 1000000;
  const firerLocal = server - 30000;    // firer's clock runs 30 s behind the server
  const receiverLocal = server + 30000; // receiver's clock runs 30 s ahead
  const fixed = (local, offset) => local + offset; // serverNow(): local clock + serverTimeOffset
  const at = fixed(firerLocal, 30000);
  const now = fixed(receiverLocal + 2000, -30000);
  assert.equal(playableEvent({ ...ev, at }, { now, viewMapId: 'm1' }), true);
  // the old way, raw local clocks: 62 s apart, so the shot was dropped
  assert.equal(playableEvent({ ...ev, at: firerLocal }, { now: receiverLocal + 2000, viewMapId: 'm1' }), false);
});

// ---- monster attacks ----

test('cleanMonsterAttack: needs a name and a range of at least 5 ft; long only when longer', () => {
  assert.deepEqual(cleanMonsterAttack({ name: ' Bite ', range: '5', long: '', effect: 'claws-1' }),
    { name: 'Bite', range: 5, long: null, effect: 'claws-1' });
  assert.deepEqual(cleanMonsterAttack({ name: 'Shortbow', range: '80', long: '320', effect: 'bolt-2' }),
    { name: 'Shortbow', range: 80, long: 320, effect: 'bolt-2' });
  assert.equal(cleanMonsterAttack({ name: 'Spit', range: '30', long: '20', effect: 'poison-1' }).long, null);
  assert.equal(cleanMonsterAttack({ name: '', range: '5' }), null);
  assert.equal(cleanMonsterAttack({ name: 'x', range: '' }), null);
  assert.equal(cleanMonsterAttack({ name: 'x', range: '0' }), null);
  assert.equal(cleanMonsterAttack({ name: 'x', range: 'abc' }), null);
  assert.equal(cleanMonsterAttack({ name: 'Firebolt', range: '120', effect: 'nope' }).effect, 'fire-1'); // default by name
  assert.equal(cleanMonsterAttack({ name: 'x'.repeat(80), range: '5' }).name.length, 40);
});

test('monsterAttackList: oldest key first, junk skipped', () => {
  const lib = { attacks: {
    ak2: { name: 'Bite', range: 5, effect: 'claws-1' },
    ak1: { name: 'Bow', range: 80, long: 320, effect: 'arrow-1' },
    bad: { range: 5 },
    low: { name: 'Zero', range: 0 },
  } };
  assert.deepEqual(monsterAttackList(lib), [
    { key: 'ak1', name: 'Bow', range: 80, long: 320, effect: 'arrow-1' },
    { key: 'ak2', name: 'Bite', range: 5, long: null, effect: 'claws-1' },
  ]);
  assert.deepEqual(monsterAttackList({}), []);
  assert.deepEqual(monsterAttackList(undefined), []);
});

test('newAttackKey: sorts by creation time and uses only Firebase-safe characters', () => {
  const a = newAttackKey(1_700_000_000_000, () => 0.5);
  const b = newAttackKey(1_700_000_005_000, () => 0.1);
  assert.ok(a < b);
  assert.match(a, /^[a-z0-9]+$/);
});

test('a push travels with the shot only when something was hit', () => {
  const shot = { sid: 's', mapId: 'm', from: { x: 0, y: 0 }, to: { x: 50, y: 0 }, effect: 'punch-1', attackName: 'Shove', uid: 'u', at: 1, push: 12 };
  const ev = fxEvent({ ...shot, target: { kind: 'monster', id: 'g1' }, targetAt: { x: 75.25, y: 25, r: 20 } });
  assert.equal(ev.push, 10);
  assert.deepEqual(ev.targetAt, { x: 75.25, y: 25 });
  assert.equal('push' in fxEvent({ ...shot, target: null }), false);
  assert.equal('push' in fxEvent({ ...shot, push: 0, target: { kind: 'monster', id: 'g1' }, targetAt: { x: 1, y: 1 } }), false);
});

test('monster attacks keep a push', () => {
  const a = cleanMonsterAttack({ name: 'Ram', range: 5, effect: '', push: '10' });
  assert.equal(a.push, 10);
  assert.equal(monsterAttackList({ attacks: { k: a } })[0].push, 10);
  assert.equal('push' in cleanMonsterAttack({ name: 'Bite', range: 5, effect: '', push: '' }), false);
});

test('fxEvent: says when a wall stopped it, and never carries a sound', () => {
  const base = { sid: 's', mapId: 'm', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, effect: 'arrow-1', target: null, attackName: 'Bow', at: 1 };
  assert.equal(fxEvent({ ...base, lands: true, wall: true }).wall, true);
  assert.equal('wall' in fxEvent({ ...base, lands: true }), false);
  assert.equal('sound' in fxEvent({ ...base, sound: 'thunder' }), false);
});

test('skillEdit: keeps only what differs from the sheet', () => {
  const bow = { range: 80, long: 320, dice: '1d6' };
  const same = { range: '80', long: '320', dice: '1d6', sound: '' };
  assert.deepEqual(skillEdit(bow, same), {});
  assert.deepEqual(skillEdit(bow, { ...same, dice: ' 2d6 + 3 ', sound: 'zap' }), { dice: '2d6 + 3', sound: 'zap' });
  assert.deepEqual(skillEdit(bow, { ...same, dice: '' }), { dice: '' });
  assert.deepEqual(skillEdit(bow, { ...same, long: '' }), { range: 80, long: null });
  assert.equal(skillEdit(bow, { ...same, range: '2' }), null);
  assert.deepEqual(skillEdit({ range: 5, long: null }, { range: '5', long: '', dice: '', sound: 'ping' }), {});
});

test('monster attacks keep a damage roll and a sound', () => {
  const bite = cleanMonsterAttack({ name: 'Bite', range: 5, effect: 'claws-1', dice: ' 1d6 + 2 ', sound: 'claw' });
  assert.deepEqual(bite, { name: 'Bite', range: 5, long: null, effect: 'claws-1', dice: '1d6 + 2', sound: 'claw' });
  assert.deepEqual(monsterAttackList({ attacks: { k: bite } }), [{ key: 'k', ...bite }]);
  assert.equal('sound' in cleanMonsterAttack({ name: 'Bite', range: 5, sound: 'death' }), false);
});

// ---- who else is hit, and walls ----

const token = (kind, id, col, row, r = 22.5) => ({ kind, id, ...centre(col, row), r });

test('visibleMonsterTargets: the DM (no fog set) gets them all', () => {
  const monsters = { a: { ...centre(1, 0), libRef: 'g' }, b: { ...centre(9, 9), libRef: 'g' } };
  assert.equal(visibleMonsterTargets(monsters, { g: {} }, grid, null).length, 2);
});

test('inTheWay: a friend is hit only when pointed at; foes always stop a shot', () => {
  const foe = token('monster', 'm', 4, 0), friend = token('char', 'f', 2, 0);
  assert.deepEqual(inTheWay([foe], [friend], centre(4, 0)), [foe]);
  assert.deepEqual(inTheWay([foe], [friend], centre(2, 0)), [foe, friend]);
  const shot = pointer => computeAim({ from: centre(0, 0), pointer, attack: { range: 60 }, grid, targets: inTheWay([foe], [friend], pointer) }).target?.id;
  assert.equal(shot(centre(4, 0)), 'm');
  assert.equal(shot(centre(2, 0)), 'f');
});

test('computeAim: it lands on the body of a token, and just short of a wall', () => {
  const from = centre(0, 0), foe = token('monster', 'm', 4, 0, 25);
  const r = computeAim({ from, pointer: centre(6, 0), attack: { range: 60 }, grid, targets: [foe] });
  near(r.end.x, foe.x - 25);
  near(r.landing.x, foe.x);
  const big = computeAim({ from, pointer: centre(6, 0), attack: { range: 60 }, grid, targets: [{ ...foe, r: 100 }] });
  near(big.landing.x, foe.x - 75, 'half a square into a huge one');
  const wall = computeAim({ from, pointer: centre(6, 0), attack: { range: 60 }, grid, walls: new Set(['v_3_0']) });
  assert.equal(wall.stoppedBy, 'wall');
  near(wall.landing.x, 10 + 3 * 50 - 2);
});

test('fxEvent and eventHits: colour, wall and everyone it hits', () => {
  const base = { sid: 's', mapId: 'm', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, effect: 'fire-2', target: null, attackName: 'Fire', at: 1 };
  const plain = fxEvent(base);
  for (const key of ['color', 'lands', 'caught']) assert.equal(key in plain, false);
  assert.equal(fxEvent({ ...base, color: '#00ff00' }).color, '#00ff00');
  assert.equal('color' in fxEvent({ ...base, color: 'green' }), false);
  const full = fxEvent({ ...base, target: { kind: 'monster', id: 'a' }, caught: [token('char', 'b', 1, 1)], lands: true });
  assert.deepEqual(full.caught, [{ kind: 'char', id: 'b' }]);
  assert.equal(full.lands, true);
  assert.deepEqual(eventHits(full), [{ kind: 'monster', id: 'a' }, { kind: 'char', id: 'b' }]);
  assert.deepEqual(eventHits(plain), []);
  assert.deepEqual(eventHits({ targetKind: 'char', targetId: 'x' }), [{ kind: 'char', id: 'x' }]); // sent by an older window
});

test('a colour is kept on an NPC attack only when it can be used', () => {
  const a = { name: 'Burn', range: 30, effect: 'fire-1' };
  assert.equal(cleanMonsterAttack({ ...a, color: '#112233' }).color, '#112233');
  assert.equal('color' in cleanMonsterAttack({ ...a, color: null }), false);
  assert.equal(cleanMonsterAttack({ ...a, effect: 'firebolt' }).effect, 'fire-1');
  assert.equal(monsterAttackList({ attacks: { k: { ...a, color: '#112233' } } })[0].color, '#112233');
});

test('size and speed of an effect: within limits, and kept only when they differ from normal', () => {
  assert.deepEqual(chosenLook({ color: '#112233', fxSize: 1.5, fxSpeed: 0.7 }), { color: '#112233', fxSize: 1.5, fxSpeed: 0.7 });
  assert.deepEqual(chosenLook({ color: 'red', fxSize: 50, fxSpeed: 0 }), { fxSize: 2, fxSpeed: 0.5 });
  for (const plain of [undefined, {}, { color: null, fxSize: 1, fxSpeed: 1 }, { fxSize: '2', fxSpeed: NaN }]) assert.deepEqual(chosenLook(plain), {});
  const ch = { attackColor: { a: '#112233' }, attackSize: { a: 2, b: 0.5 }, attackSpeed: { b: 9 } };
  assert.deepEqual(characterLook(ch, 'a'), { color: '#112233', fxSize: 2 });
  assert.deepEqual(characterLook(ch, 'b'), { fxSize: 0.5, fxSpeed: 2 });
  assert.deepEqual([characterLook(ch, 'c'), characterLook(null, 'a')], [{}, {}]);
  assert.deepEqual(lookWrites('a', { color: null, fxSize: 1.4, fxSpeed: 1 }), { 'attackColor/a': null, 'attackSize/a': 1.4, 'attackSpeed/a': null });
  const npc = cleanMonsterAttack({ name: 'Bite', range: 5, effect: 'bite-2', fxSize: 1.5, fxSpeed: 1 });
  assert.deepEqual(npc, { name: 'Bite', range: 5, long: null, effect: 'bite-2', fxSize: 1.5 });
  assert.equal(monsterAttackList({ attacks: { k: npc } })[0].fxSize, 1.5);
  const ev = fxEvent({ sid: 's', mapId: 'm', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, effect: 'fire-2', attackName: 'Fire', at: 1, fxSize: 2, fxSpeed: 1 });
  assert.equal(ev.fxSize, 2);
  assert.equal('fxSpeed' in ev, false);
});

test('computeHelpAim: past everyone to the token under the pointer, or yourself', () => {
  const self = token('char', 'me', 0, 0), foe = token('monster', 'foe', 2, 0), ally = token('char', 'ally', 4, 0);
  const aim = (pointer, more) => computeHelpAim({ from: centre(0, 0), pointer, attack: { range: 60 }, grid, self, targets: [foe, ally], ...more });
  assert.deepEqual(aim(centre(4, 0)).target, { kind: 'char', id: 'ally' });
  assert.equal(aim(centre(5, 0)).target, null);
  assert.equal(aim(centre(4, 0), { walls: new Set(['v_3_0']) }).stoppedBy, 'wall');
  const me = aim({ x: centre(0, 0).x + 5, y: centre(0, 0).y });
  assert.deepEqual([me.target, me.ft, me.landing], [{ kind: 'char', id: 'me' }, 0, centre(0, 0)]);
  assert.ok(helps({ help: true }, 'fire-1') && helps({}, 'holy-1') && !helps({}, 'curse-1') && !helps(undefined, 'fire-1'));
  assert.equal(fxEvent({ sid: 's', mapId: 'm', from: self, to: self, effect: 'healing-1', target: me.target, attackName: 'Heal', at: 1, help: true }).help, true);
});

test('eventHealth: the points typed for the tokens hit, damage or healing', () => {
  const base = { sid: 's', mapId: 'm', from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, effect: 'fire-2', attackName: 'Fireball', at: 1 };
  const [g1, g2, ally] = [{ kind: 'monster', id: 'g1' }, { kind: 'monster', id: 'g2' }, { kind: 'char', id: 'a' }];
  const area = fxEvent({ ...base, caught: [g1, g2, ally], points: [{ ...g1, n: 12 }, { ...g2, n: 0 }, { ...ally, n: 6 }] });
  assert.deepEqual(eventHealth(area), [{ ...g1, change: -12 }, { ...ally, change: -6 }]);
  assert.deepEqual(eventHealth(fxEvent({ ...base, target: ally, help: true, points: [{ ...ally, n: 5 }] })), [{ ...ally, change: 5 }]);
  assert.deepEqual(eventHealth(fxEvent({ ...base, target: g1 })), []);
  // another browser's event is not trusted: a token it didn't hit, one named twice, no number
  assert.deepEqual(eventHealth({ ...area, points: [{ kind: 'monster', id: 'other', n: 5 }, { ...g1, n: 3 }, { ...g1, n: 3 }, { ...g2, n: -4 }, null] }), [{ ...g1, change: -3 }]);
});

test('computeAim: feet count to the nearest square of a big target, and so does disadvantage', () => {
  const g = { cellPx: 100, offX: 0, offY: 0 }, from = { x: 1050, y: 1050 };
  const aim = (mine, theirs, empty, attack) => {
    const x = from.x + (mine / 2 + empty + theirs / 2) * 100;
    return computeAim({ from, pointer: { x, y: from.y }, attack, extraCells: (mine - 1) / 2, grid: g, targets: [{ kind: 'monster', id: 't', x, y: from.y, r: theirs * 50 }] });
  };
  for (const mine of [1, 2, 3]) for (const theirs of [1, 2, 3, 4]) {
    const beside = aim(mine, theirs, 0, { range: 5 });
    assert.deepEqual([beside.target?.id, beside.ft], ['t', 5], `${mine} on ${theirs}`);
    assert.equal(aim(mine, theirs, 1, { range: 5 }).target, null);
    assert.deepEqual([3, 4].map(n => aim(mine, theirs, n, { range: 20, long: 60 })).map(r => [r.ft, r.longRange]), [[20, false], [25, true]]);
  }
});

test('lineStart: at the edge of the token, nothing when the line ends before it', () => {
  assert.deepEqual(lineStart({ x: 0, y: 0 }, { x: 30, y: 40 }, 25), { x: 15, y: 20 });
  assert.equal(lineStart({ x: 0, y: 0 }, { x: 10, y: 0 }, 25), null);
  assert.equal(lineStart({ x: 0, y: 0 }, { x: 0, y: 0 }, 25), null);
});
