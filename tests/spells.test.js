import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESETS, LOOKS, SHAPES, cleanChoice, cleanSpell, snapSpell, pullWall, spellBox, onOpenGround, spellsIn, goneUpdates, clockUpdates,
} from '../js/spells.js';

const grid = { cellPx: 50, offX: 10, offY: 0 };
const web = { name: 'Web', look: 'web', shape: 'square', size: 20 };
const open = (...keys) => new Set(keys);

test('every ready-made spell can be placed as it is', () => {
  for (const p of PRESETS) assert.deepEqual(cleanChoice(p), { name: p.name, look: p.look, shape: p.shape, size: p.size });
  assert.equal(new Set(PRESETS.map(p => p.name)).size, PRESETS.length);
  assert.ok(LOOKS.length && SHAPES.length);
});

test('a choice or a stored spell that makes no sense is dropped or tidied', () => {
  assert.equal(cleanChoice({ ...web, size: 4 }), null);
  assert.equal(cleanChoice({ ...web, size: 'x' }), null);
  assert.equal(cleanChoice({ ...web, shape: 'constructor' }), null);
  assert.deepEqual(cleanChoice({ shape: 'circle', size: 9999, look: 'x" onload=1', name: '  ' }), { name: 'Spell', look: 'magic', shape: 'circle', size: 300 });
  assert.equal(cleanSpell({ ...web, x: '1', y: 2 }), null);
  assert.equal(cleanSpell(null), null);
  assert.equal(cleanSpell({ ...web, shape: 'wall', x: 1, y: 2 }), null, 'a wall needs its other end');
  assert.deepEqual(cleanSpell({ ...web, x: 1, y: 2, at: 5, other: 1 }), { ...web, x: 1, y: 2 });
});

test('it snaps to a corner of the grid, an odd square to the middle of a square', () => {
  assert.deepEqual(snapSpell(web, { x: 130, y: 80 }, grid), { x: 110, y: 100 });
  assert.deepEqual(snapSpell({ shape: 'circle', size: 5 }, { x: 130, y: 80 }, grid), { x: 110, y: 100 });
  assert.deepEqual(snapSpell({ shape: 'square', size: 15 }, { x: 130, y: 80 }, grid), { x: 135, y: 75 });
});

test('a wall goes from corner to corner and stops at its longest', () => {
  assert.deepEqual(pullWall({ size: 60 }, { x: 12, y: 3 }, { x: 208, y: -4 }, grid), { x: 10, y: 0, x2: 210, y2: 0, ft: 20 });
  assert.deepEqual(pullWall({ size: 60 }, { x: 10, y: 0 }, { x: 10, y: 5000 }, grid), { x: 10, y: 0, x2: 10, y2: 600, ft: 60 });
  assert.equal(pullWall({ size: 60 }, { x: 10, y: 0 }, { x: 14, y: 2 }, grid).ft, 0);
});

test('the box it is drawn in', () => {
  assert.deepEqual(spellBox({ ...web, x: 110, y: 100 }, grid), { x: 10, y: 0, w: 200, h: 200, turn: 0 });
  assert.deepEqual(spellBox({ shape: 'circle', size: 20, x: 210, y: 200 }, grid), { x: 10, y: 0, w: 400, h: 400, turn: 0 });
  assert.deepEqual(spellBox({ shape: 'wall', size: 60, x: 10, y: 0, x2: 10, y2: 200 }, grid), { x: -90, y: 80, w: 200, h: 40, turn: Math.PI / 2 });
});

test('a player hears of a spell only when part of it is on a revealed square', () => {
  const s = { ...web, x: 110, y: 100 }; // squares 0 to 3 both ways
  assert.equal(onOpenGround(s, open('3_3'), grid), true);
  assert.equal(onOpenGround(s, open('4_3', '3_4'), grid), false, 'next to it is not in it');
  const c = { shape: 'circle', size: 20, x: 210, y: 200 }; // squares 0 to 7, without the corners
  assert.equal(onOpenGround(c, open('0_0', '7_7'), grid), false);
  assert.equal(onOpenGround(c, open('0_3'), grid), true);
  const w = { shape: 'wall', size: 60, x: 10, y: 100, x2: 210, y2: 100 };
  assert.equal(onOpenGround(w, open('2_2'), grid), true);
  assert.equal(onOpenGround(w, open('2_4', '5_2'), grid), false);
  assert.equal(onOpenGround(w, open(), grid), false);
});

const turns = (round, i, id = 'b1') => ({ id, mapId: 'm1', phase: 'turns', turn: { round, i } });
const from = (round, i, battle = 'b1') => ({ battle, round, i });

test('the spells of a room: the DM\'s and the players\', until their rounds are over', () => {
  const at = { x: 1, y: 2 };
  const stored = { a: { ...web, ...at, at: 3 }, b: { ...web, ...at, at: 1, rounds: 1, clock: from(1, 0) }, bad: { name: 'x' } };
  const characters = { c1: { spells: { c: { ...web, ...at, at: 2, room: 'm1', rounds: 3 }, d: { ...web, ...at, room: 'm2' } } }, c2: {} };
  const ids = battle => spellsIn('m1', { stored, characters, battle }).map(s => [s.id, s.charId, s.left]);
  assert.deepEqual(ids(turns(1, 1)), [['b', null, 1], ['c', 'c1', 3], ['a', null, null]]);
  assert.deepEqual(ids(turns(2, 0)), [['c', 'c1', 3], ['a', null, null]]);
  assert.deepEqual(ids(null), [['c', 'c1', 3], ['a', null, null]], 'a running countdown ends with its battle');
  assert.deepEqual(spellsIn('m1', { stored: null, characters: null, battle: null }), []);
});

test('what is over goes with the next write, and waiting countdowns start in their own room', () => {
  const stored = { a: { room: 'm1', rounds: 1, clock: from(1, 0) }, b: { room: 'm1', rounds: 2 }, c: { room: 'gone' }, d: { room: 'm2', rounds: 2 }, e: { room: 'm1' } };
  assert.deepEqual(goneUpdates(stored, null, ['m1', 'm2']), { a: null, c: null });
  assert.deepEqual(goneUpdates(undefined, null, null), {});
  assert.deepEqual(clockUpdates(stored, 'now', 'm1'), { 'b/clock': 'now' });
  assert.deepEqual(clockUpdates({ a: { rounds: 2 } }, 'now'), { 'a/clock': 'now' });
});
