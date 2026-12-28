import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSpread, spreadMs, frontAt, darkness, isReached, SOFT } from '../js/spread.js';
import { wallKeysBetween } from '../js/walls.js';

const grid = { cellPx: 50, offX: 0, offY: 0 };
const block = (c0, r0, c1, r1) => {
  const cells = [];
  for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) cells.push(`${c}_${r}`);
  return cells;
};
const wall = (c0, r0, c1, r1) => wallKeysBetween({ col: c0, row: r0 }, { col: c1, row: r1 });
const plan = (before, fresh, walls = []) => planSpread({
  before: new Set(before), after: new Set([...before, ...fresh]), walls: new Set(walls), grid, mapW: 2000, mapH: 1000,
});
// The squares light gets to first, within a hair.
const first = p => {
  const least = Math.min(...p.reachedAt.values());
  return [...p.reachedAt].filter(([, d]) => d < least + 0.02).map(([k]) => k).sort();
};
const near = (a, b, by = 0.15) => assert.ok(Math.abs(a - b) <= by, `${a} is not about ${b}`);

const seen = block(0, 0, 4, 6), room = block(5, 0, 11, 6); // side by side, sharing the line at column 5

test('one gap in the wall: a circle of light from the gap', () => {
  const p = plan(seen, room, [...wall(5, 0, 5, 1), ...wall(5, 2, 5, 7)]); // open at row 1
  assert.deepEqual(first(p), ['5_1']);
  near(p.reachedAt.get('9_1'), 4.5);
  near(p.reachedAt.get('9_5'), Math.hypot(4.5, 3.5)); // round, not in steps along the squares
});

test('two gaps: light from both, meeting between them', () => {
  const p = plan(seen, room, [...wall(5, 1, 5, 6)]); // open at rows 0 and 6
  assert.deepEqual(first(p), ['5_0', '5_6']);
  near(p.reachedAt.get('5_1'), p.reachedAt.get('5_5'), 0.01);
  near(p.reachedAt.get('5_3'), 2.55);
});

test('a wall without a gap: from the middle of the shared side', () => {
  assert.deepEqual(first(plan(seen, room, wall(5, 0, 5, 7))), ['5_3']);
  // the new room is longer than what it shares
  assert.deepEqual(first(plan(block(0, 0, 4, 2), room, wall(5, 0, 5, 7))), ['5_1']);
});

test('no walls: in from every side that touches', () => {
  assert.deepEqual(first(plan(seen, room)), block(5, 0, 5, 6));
  const p = plan([...seen, ...block(12, 0, 13, 6)], room); // between two parts already seen
  assert.deepEqual(first(p), [...block(5, 0, 5, 6), ...block(11, 0, 11, 6)].sort());
  near(p.far, 3.5);
});

test('fog between them: a circle from the middle of the new squares', () => {
  const p = plan(seen, block(8, 0, 12, 4));
  assert.deepEqual(first(p), ['10_2']);
  near(p.reachedAt.get('12_2'), 2);
  near(p.reachedAt.get('12_4'), Math.hypot(2, 2));
  assert.deepEqual(first(plan([], block(8, 0, 12, 4))), ['10_2'], 'nothing seen before');
  assert.deepEqual(first(plan(seen, ['5_7', '6_7'])), ['5_7', '6_7'], 'touching at a corner is not touching');
  const ring = block(8, 0, 12, 4).filter(k => k !== '10_2');
  assert.equal(first(plan(seen, ring)).length, 1, 'a middle that is not revealed: the nearest square that is');
});

test('several areas at once each follow their own case', () => {
  const p = plan(seen, [...block(5, 0, 7, 6), ...block(20, 0, 22, 2)], wall(5, 0, 5, 7));
  near(p.reachedAt.get('5_3'), 0.5);
  near(p.reachedAt.get('21_1'), 0, 0.2);
});

test('light goes round a wall inside the new area, never through it', () => {
  // in at the top left; a wall from the top down to row 6 parts the room, open below
  const p = plan(seen, room, [...wall(5, 1, 5, 7), ...wall(8, 0, 8, 6)]);
  assert.ok(p.reachedAt.get('8_0') > p.reachedAt.get('7_0') + 5);
  near(p.reachedAt.get('8_0'), Math.hypot(3, 5.5) + 5.5, 0.6);
});

test('a part walled off from the light starts from the middle of the wall they share, after it', () => {
  const p = plan(seen, room, [...wall(5, 1, 5, 7), ...wall(8, 0, 8, 7)]);
  const back = block(8, 0, 11, 6).map(k => p.reachedAt.get(k));
  assert.equal(Math.min(...back), p.reachedAt.get('8_3'));
  assert.ok(p.reachedAt.get('8_3') > p.reachedAt.get('7_3'));
  for (const d of p.reachedAt.values()) assert.ok(Number.isFinite(d));
  const alone = plan([], room, wall(8, 0, 8, 7)); // and where fog lies between
  for (const d of alone.reachedAt.values()) assert.ok(Number.isFinite(d));
});

test('nothing new, hidden squares and squares off the map need no light', () => {
  assert.equal(plan(seen, []), null);
  assert.equal(planSpread({ before: new Set(seen), after: new Set(), walls: new Set(), grid, mapW: 2000, mapH: 1000 }), null);
  assert.equal(plan(seen, ['900_900']), null);
});

test('a whole large map is worked out in a moment', () => {
  const start = performance.now();
  const p = planSpread({ before: new Set(['0_0']), after: new Set(block(0, 0, 199, 199)), walls: new Set(), grid, mapW: 10000, mapH: 10000 });
  assert.equal(p.cells.length, 39999);
  assert.ok(performance.now() - start < 5000);
});

test('the light starts dark, ends full everywhere, and takes longer for a longer way', () => {
  assert.equal(darkness(0, frontAt(0, 2000, 8)), 1);
  assert.equal(darkness(8, frontAt(2000, 2000, 8)), 0);
  assert.ok(isReached(8, frontAt(2000, 2000, 8)));
  assert.ok(!isReached(0, 0));
  near(darkness(2, 2 + SOFT / 2), 0.5, 0.001);
  assert.ok(spreadMs(1) < spreadMs(10) && spreadMs(1000) === 4500);
});

test('from a character that stands in the new squares: outwards, and through the gaps in walls', () => {
  const from = { x: 6.5, y: 3.5 };
  const at = (before, fresh, walls = []) => planSpread({ before: new Set(before), after: new Set([...before, ...fresh]), walls: new Set(walls), grid, mapW: 2000, mapH: 1000, from });
  assert.deepEqual(first(at([], room)), ['6_3']);
  assert.deepEqual(first(at(seen, room)), ['6_3'], 'not from the squares seen before');
  // a wall across the room with one gap, at row 0: the far side is reached round it
  const p = at([], room, wall(9, 1, 9, 7));
  assert.ok(p.reachedAt.get('9_3') > p.reachedAt.get('9_0') + 1);
  // behind fog: later than all that is nearer
  const q = at([], [...room, ...block(20, 0, 22, 2)]);
  assert.ok(q.reachedAt.get('21_1') > q.reachedAt.get('11_3'));
  assert.deepEqual(first(at([...seen, '6_3'], room.filter(k => k !== '6_3'))).includes('6_3'), false, 'it could see already');
});
