import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushFeet, cleanPush, pushDirection, pushedTo } from '../js/knockback.js';

const grid = { cellPx: 50, offX: 0, offY: 0 };
const mapSize = { w: 1000, h: 1000 };
const cell = (col, row, size = 1) => ({ x: (col + 0.5) * 50, y: (row + 0.5) * 50, size });
const push = (from, target, ft, extra = {}) => {
  const r = pushedTo({ from, target, ft, grid, mapSize, walls: new Set(), ...extra });
  return [Math.floor(r.x / 50), Math.floor(r.y / 50), r.ft];
};

test('pushFeet reads the distance out of rules text', () => {
  const cases = [
    ['you can push the creature up to 10 feet away from you in a straight line.', 10],
    ['<p>…takes 2d8 thunder damage and is <b>pushed</b> 10&nbsp;feet away from you.</p>', 10],
    ['The target must succeed on a save or be knocked back 15 feet.', 15],
    ['The blow knocks the target back 5 ft.', 5],
    ['a 15-foot cube. Each creature is pushed 10 feet', 10],
    ['You can shove a creature within 5 feet of you.', 0],          // a reach
    ['You can push heavy objects. You move 30 feet.', 0],            // another sentence
    ['Your speed increases by 10 feet.', 0],
    ['', 0], [null, 0],
  ];
  for (const [text, ft] of cases) assert.equal(pushFeet(text), ft, String(text));
});

test('cleanPush: whole squares, 0 to 60', () => {
  assert.deepEqual([0, 5, 12, '10', 500, -5, 'x', undefined].map(cleanPush), [0, 5, 10, 10, 60, 0, 0, 0]);
});

test('pushDirection: the nearest of eight directions', () => {
  const o = { x: 0, y: 0 };
  assert.deepEqual(pushDirection(o, { x: 100, y: 10 }), { dx: 1, dy: 0 });
  assert.deepEqual(pushDirection(o, { x: 100, y: 90 }), { dx: 1, dy: 1 });
  const up = pushDirection(o, { x: -5, y: -100 });
  assert.equal(up.dy, -1);
  assert.equal(Math.abs(up.dx), 0);
  assert.equal(pushDirection(o, o), null);
});

test('pushedTo: straight away from the attacker, square by square', () => {
  assert.deepEqual(push(cell(4, 5), cell(5, 5), 10), [7, 5, 10]);
  assert.deepEqual(push(cell(6, 6), cell(5, 5), 15), [2, 2, 15]);
  assert.deepEqual(push(cell(5, 5), cell(5, 5), 10), [5, 5, 0]); // on the same spot: nowhere to go
  assert.deepEqual(push(cell(4, 5), cell(5, 5), 0), [5, 5, 0]);
});

test('pushedTo: stops at a wall, the map edge and another token', () => {
  assert.deepEqual(push(cell(4, 5), cell(5, 5), 20, { walls: new Set(['v_7_5']) }), [6, 5, 5.2]); // on to the wall
  // a wall right beside the target: it still goes the bit that is left (2.5 px here)
  const nudged = pushedTo({ from: cell(4, 5), target: cell(5, 5), ft: 10, grid, mapSize, walls: new Set(['v_6_5']) });
  assert.deepEqual([Math.round(nudged.x), nudged.y, nudged.ft], [277, 275, 0.2]);
  assert.deepEqual(push(cell(17, 5), cell(18, 5), 20), [19, 5, 5]);
  assert.deepEqual(push(cell(4, 5), cell(5, 5), 20, { others: [cell(8, 5)] }), [7, 5, 10]);
  assert.deepEqual(push(cell(4, 5), cell(5, 5), 10, { others: [cell(5, 5)] }), [7, 5, 10]); // stacked at the start
});

test('pushedTo: a character stops where dragging it would, by its drawn width', () => {
  const r = pushedTo({ from: cell(4, 5), target: { ...cell(5, 5), kind: 'char' }, ft: 10, grid, mapSize, walls: new Set(['v_6_5']) });
  assert.equal(Math.round(r.x * 10) / 10, 279.7); // 0.9 × 50 px wide: 20.25 px short of the wall
});

test('pushedTo: a 2×2 token is stopped by a wall in front of either half', () => {
  const big = { x: 300, y: 300, size: 2 }; // covers squares 5–6 × 5–6
  const from = { x: 100, y: 300 };
  const go = walls => pushedTo({ from, target: big, ft: 10, grid, mapSize, walls: new Set(walls) }).ft;
  assert.equal(go([]), 10);
  assert.equal(go(['v_8_5']), 5.5);  // upper half
  assert.equal(go(['v_8_6']), 5.5);  // lower half
  assert.equal(go(['h_7_6']), 0.5);  // a wall that would run through its middle
});
