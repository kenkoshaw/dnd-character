import { test } from 'node:test';
import assert from 'node:assert/strict';
import { straightFt, measureDrag } from '../js/measure.js';

const grid = { cellPx: 50, offX: 10, offY: 20 }; // 5 ft per 50 px

test('straightFt: the straight distance to the nearest foot, not whole squares', () => {
  assert.equal(straightFt({ x: 12, y: 22 }, { x: 82, y: 22 }, grid), 7);   // inside and past one square
  assert.equal(straightFt({ x: 0, y: 0 }, { x: 150, y: 200 }, grid), 25);  // 15 by 20 ft
  assert.equal(straightFt({ x: 35, y: 45 }, { x: 85, y: 95 }, grid), 7);   // one square diagonally
  assert.equal(straightFt({ x: 85, y: 95 }, { x: 35, y: 45 }, grid), 7);   // direction doesn't matter
  assert.equal(straightFt({ x: 12, y: 22 }, { x: 12, y: 22 }, grid), 0);
});

test('measureDrag: the streamed record, marked as a measurement', () => {
  assert.deepEqual(
    measureDrag({ uid: 'u1', mapId: 'm1', start: { x: 35, y: 45 }, current: { x: 185, y: 145 } }),
    { by: 'u1', startX: 35, startY: 45, x: 185, y: 145, mapId: 'm1', measure: true },
  );
});
