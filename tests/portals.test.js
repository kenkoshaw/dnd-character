import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanPortals, pairRecords, sideAt, portalEntered, portalPressed, portalNear, otherEnd, comesOutAt, isLit, cameInDark, createDarkScreen, arrowPath, freeTint, portalColor,
} from '../js/portals.js';

const grid = { cellPx: 100, offX: 0, offY: 0 };
const walls = new Set(['h_1_1', 'h_2_1', 'h_3_1', 'v_5_5']);
const [a, b] = pairRecords('p1', { mapId: 'hall', key: 'h_2_1', side: 1 }, { mapId: 'hall', key: 'v_5_5', side: -1 });
const portals = cleanPortals({ h_2_1: a, v_5_5: b }, walls);
const enter = (from, to, more = {}) => portalEntered(from, to, { portals, walls, grid, clearance: 40, ...more })?.key ?? null;

test('a portal needs its wall, its pair and a place to lead to', () => {
  assert.equal(portals.size, 2);
  assert.equal(cleanPortals({ h_9_9: a, h_1_1: { to: 'x' }, junk: a, h_3_1: { pair: 'p' } }, walls).size, 0);
  assert.equal(cleanPortals(null, walls).size, 0);
});

test('walking in works from the open side only', () => {
  assert.equal(enter({ x: 250, y: 150 }, { x: 250, y: 60 }), 'h_2_1'); // from below, its open side
  assert.equal(enter({ x: 250, y: 50 }, { x: 250, y: 150 }), null); // from the back
  assert.equal(enter({ x: 450, y: 550 }, { x: 560, y: 550 }), 'v_5_5');
  assert.equal(enter({ x: 550, y: 550 }, { x: 440, y: 550 }), null);
});

test('a fast drag walks in too, but not past it, along it, or through another wall', () => {
  assert.equal(enter({ x: 250, y: 400 }, { x: 250, y: -500 }), 'h_2_1');
  assert.equal(enter({ x: 150, y: 150 }, { x: 150, y: 50 }), null); // the plain wall beside it
  assert.equal(enter({ x: 210, y: 145 }, { x: 290, y: 95 }), null); // sliding along it
  assert.equal(enter({ x: 250, y: 350 }, { x: 250, y: 50 }, { walls: new Set([...walls, 'h_2_2']) }), null);
  assert.equal(enter({ x: 250, y: 350 }, { x: 250, y: 50 }, { isOpen: (c, r) => r !== 2 }), null); // fog before it
  assert.equal(enter({ x: 250, y: 150 }, { x: 250, y: 50 }, { isOpen: (c, r) => r >= 1 }), 'h_2_1'); // fog behind it
});

test('pressed against it at the end of a corridor, it goes in wherever the pointer is behind the wall', () => {
  const corridor = new Set([...walls, 'v_2_1', 'v_3_1']), at = { x: 258, y: 141 };
  assert.equal(enter({ x: 250, y: 145 }, { x: 390, y: 60 }, { walls: corridor }), null); // by the line alone, a miss
  assert.equal(enter({ x: 250, y: 145 }, { x: 390, y: 60 }, { walls: corridor, at }), 'h_2_1');
  assert.equal(enter({ x: 350, y: 145 }, { x: 390, y: 60 }, { at: { x: 390, y: 141 } }), null); // against the plain wall beside it
});

test('let go against it: in when it was being pushed on, not when it was only put beside it', () => {
  const press = (at, to, list = portals) => portalPressed(at, to, { portals: list, grid, clearance: 40 })?.key ?? null;
  assert.equal(press({ x: 250, y: 140 }, { x: 250, y: 105 }), 'h_2_1');
  assert.equal(press({ x: 250, y: 145 }, { x: 250, y: 145 }), null);
  assert.equal(press({ x: 250, y: 60 }, { x: 250, y: 95 }), null); // its back
  assert.equal(press({ x: 250, y: 140 }, { x: 250, y: 105 }, new Map()), null);
});

test('a click at a portal: on its wall or on the square before it', () => {
  assert.equal(portalNear({ x: 250, y: 90 }, portals, grid).key, 'h_2_1');
  assert.equal(portalNear({ x: 210, y: 170 }, portals, grid).key, 'h_2_1');
  assert.equal(portalNear({ x: 250, y: 20 }, portals, grid), null);
});

test('a token too wide for the way there does not get in', () => {
  const narrow = new Set([...walls, 'v_2_1', 'v_3_1', 'v_2_2', 'v_3_2']);
  assert.equal(enter({ x: 250, y: 420 }, { x: 250, y: 50 }, { walls: narrow, clearance: 90 }), null);
  assert.equal(enter({ x: 250, y: 420 }, { x: 250, y: 50 }, { walls: narrow }), 'h_2_1');
});

test('a one-way portal lets nobody in at its far end', () => {
  const [one, two] = pairRecords('p', { mapId: 'hall', key: 'h_2_1', side: 1 }, { mapId: 'hall', key: 'v_5_5', side: -1 }, { way: 'in' });
  const oneWay = cleanPortals({ h_2_1: one, v_5_5: two }, walls);
  assert.equal(two.way, 'out');
  assert.equal(enter({ x: 250, y: 150 }, { x: 250, y: 60 }, { portals: oneWay }), 'h_2_1');
  assert.equal(enter({ x: 450, y: 550 }, { x: 560, y: 550 }, { portals: oneWay }), null);
});

test('the other end, in the same room and in another', () => {
  assert.equal(otherEnd(portals.get('h_2_1'), 'hall', portals).key, 'v_5_5');
  assert.equal(otherEnd(portals.get('v_5_5'), 'hall', portals).key, 'h_2_1');
  const [here, there] = pairRecords('q', { mapId: 'hall', key: 'h_1_1', side: 1 }, { mapId: 'crypt', key: 'h_1_1', side: 1 }); // the same edge in both rooms
  const hall = cleanPortals({ h_1_1: here }, walls), crypt = cleanPortals({ h_1_1: there }, walls);
  assert.equal(otherEnd(hall.get('h_1_1'), 'hall', crypt).to, 'hall');
  assert.equal(otherEnd(hall.get('h_1_1'), 'hall', cleanPortals({}, walls)), null);
});

test('coming out: in front of the open side, beside it when taken, never through a wall', () => {
  const end = portals.get('v_5_5');
  assert.deepEqual(comesOutAt(end, { grid, walls }), { x: 450, y: 550 });
  assert.deepEqual(comesOutAt(end, { grid, walls, taken: new Set(['4_5']) }), { x: 350, y: 550 }); // the wall is to the right
  assert.deepEqual(comesOutAt(end, { grid, walls, size: 2 }), { x: 400, y: 550 });
  assert.deepEqual(comesOutAt(portals.get('h_2_1'), { grid, walls, taken: new Set(['2_1', '3_1', '1_1']) }), { x: 250, y: 250 });
  assert.deepEqual(comesOutAt(end, { grid, walls, taken: new Set(['4_5']), inMap: (c, r) => c === 4 && r === 5 }), { x: 450, y: 550 });
});

test('the side of a click, and an arrow for every way', () => {
  assert.equal(sideAt('h_2_1', { x: 250, y: 110 }, grid), 1);
  assert.equal(sideAt('v_5_5', { x: 480, y: 550 }, grid), -1);
  assert.equal((arrowPath({ key: 'h_2_1', side: 1, way: 'both' }, grid).match(/M/g)).length, 3);
  assert.equal((arrowPath({ key: 'h_2_1', side: 1, way: 'in' }, grid).match(/M/g)).length, 2);
});

test('pairs that share a room get different colours', () => {
  const pairs = [];
  for (let i = 0; i < 8; i++) pairs.push({ tint: freeTint(pairs) });
  assert.equal(new Set(pairs.map(p => portalColor(p.tint))).size, 8);
  assert.equal(freeTint(pairs), 0);
});

test('in the dark until the room is unlocked and the square is revealed', () => {
  const pos = { x: 250, y: 150 }, revealed = new Set(['2_1']);
  assert.equal(isLit({ unlocked: true, grid, revealed, pos }), true);
  assert.equal(isLit({ unlocked: false, grid, revealed, pos }), false);
  assert.equal(isLit({ unlocked: true, grid, revealed: new Set(['3_1']), pos }), false);
  assert.equal(isLit({ unlocked: true, grid, revealed: null, pos }), false);
  assert.equal(cameInDark({ dark: 'crypt' }, 'crypt'), true);
  assert.equal(cameInDark({ dark: 'crypt' }, 'hall'), false);
  assert.equal(cameInDark({}, null), false);
});

test('in the dark: the dark screen for a while, then looking round, until the character can see', () => {
  let time = 0;
  const dark = createDarkScreen({ ms: 100, now: () => time });
  assert.equal(dark.phase(false, 'hall'), null);
  assert.equal(dark.phase(true, 'crypt'), 'screen');
  assert.equal(dark.left(), 100);
  time = 60;
  assert.equal(dark.phase(false, 'crypt'), 'screen', 'revealed at once: the screen stays its time');
  time = 100;
  assert.equal(dark.phase(false, 'crypt'), null);
  assert.equal(dark.phase(true, 'cave'), 'screen');
  time = 250;
  assert.equal(dark.phase(true, 'cave'), 'looking');
  assert.equal(dark.phase(true, 'attic'), 'looking', 'moved on in the dark: not shown again');
  assert.equal(dark.phase(false, 'attic'), null);
  assert.equal(dark.phase(true, 'cellar'), 'screen', 'into the dark once more, after seeing');
  time = 300;
  assert.equal(dark.phase(true, 'attic'), 'screen');
  assert.equal(dark.left(), 50, 'moved on meanwhile: it does not start again');
  assert.equal(dark.phase(false, 'hall'), null, 'taken back out: no waiting');
});
