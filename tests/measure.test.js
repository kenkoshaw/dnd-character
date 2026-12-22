import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellCentre, measureDrag } from '../js/measure.js';
import { distanceFt } from '../js/geometry.js';

// Cell (col,row) spans x 10+50·col .. 60+50·col, y 20+50·row .. 70+50·row.
const grid = { cellPx: 50, offX: 10, offY: 20 };

test('cellCentre: the middle of the square the point is in, offsets and negatives included', () => {
  assert.deepEqual(cellCentre({ x: 11, y: 21 }, grid), { x: 35, y: 45 });
  assert.deepEqual(cellCentre({ x: 59, y: 69 }, grid), { x: 35, y: 45 });
  assert.deepEqual(cellCentre({ x: 160, y: 120 }, grid), { x: 185, y: 145 }); // on a grid line: the square after it
  assert.deepEqual(cellCentre({ x: 5, y: 5 }, grid), { x: -15, y: -5 });     // left of and above the grid origin
});

test('a ruler between two cell centres reads whole squares, diagonals as 5 ft', () => {
  const a = cellCentre({ x: 12, y: 22 }, grid), b = cellCentre({ x: 205, y: 130 }, grid);
  assert.equal(distanceFt(a, b, grid), 15); // 3 across, 2 down
  assert.equal(distanceFt(a, a, grid), 0);
});

test('measureDrag: the streamed record, marked as a measurement', () => {
  assert.deepEqual(
    measureDrag({ uid: 'u1', mapId: 'm1', start: { x: 35, y: 45 }, current: { x: 185, y: 145 } }),
    { by: 'u1', startX: 35, startY: 45, x: 185, y: 145, mapId: 'm1', measure: true },
  );
});
