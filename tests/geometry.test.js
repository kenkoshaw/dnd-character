import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  screenToWorld, worldToScreen, cellOf, cellKey, parseCellKey, cellRect,
  distanceFt, clampView, fitZoom, borderFor, calibrate, clampToRevealed, squareCentre,
} from '../js/geometry.js';

const view = { panX: 100, panY: 50, zoom: 2 };
const grid = { cellPx: 50, offX: 10, offY: 20 };

test('screenToWorld inverts worldToScreen', () => {
  const w = screenToWorld(300, 250, view);
  assert.deepEqual(w, { x: 100, y: 100 });
  assert.deepEqual(worldToScreen(w.x, w.y, view), { x: 300, y: 250 });
});

test('cellOf maps world px to grid cell', () => {
  assert.deepEqual(cellOf(10, 20, grid), { col: 0, row: 0 });
  assert.deepEqual(cellOf(59.9, 69.9, grid), { col: 0, row: 0 });
  assert.deepEqual(cellOf(60, 70, grid), { col: 1, row: 1 });
  assert.deepEqual(cellOf(5, 15, grid), { col: -1, row: -1 }); // left of offset
});

test('cellKey round-trips', () => {
  assert.equal(cellKey(3, -2), '3_-2');
  assert.deepEqual(parseCellKey('3_-2'), { col: 3, row: -2 });
});

test('squareCentre: any point in a square gives that square\'s centre', () => {
  assert.deepEqual(squareCentre(10, 20, grid), { x: 35, y: 45 });
  assert.deepEqual(squareCentre(59.9, 69.9, grid), { x: 35, y: 45 });
  assert.deepEqual(squareCentre(60, 69.9, grid), { x: 85, y: 45 });
  assert.deepEqual(squareCentre(9, 20, grid), { x: -15, y: 45 }); // left of offset
});

test('cellRect returns world-px rect', () => {
  assert.deepEqual(cellRect(1, 2, grid), { x: 60, y: 120, w: 50, h: 50 });
});

test('distanceFt: 5 ft per square entered, diagonals count 5 ft', () => {
  // grid cells start at x=10, y=20 and are 50 px; (35, 45) is in cell 0_0
  const at = (col, row) => ({ x: 35 + col * 50, y: 45 + row * 50 });
  assert.equal(distanceFt(at(0, 0), at(2, 0), grid), 10);  // 2 squares straight
  assert.equal(distanceFt(at(0, 0), at(3, 3), grid), 15);  // 3 squares diagonal
  assert.equal(distanceFt(at(0, 0), at(3, 4), grid), 20);  // mixed: max(3, 4)
  assert.equal(distanceFt(at(0, 0), at(2, 1), grid), 10);  // knight move
  assert.equal(distanceFt(at(1, 1), at(-1, 0), grid), 10); // direction doesn't matter
});

test('calibrate: X-axis only (points on one row)', () => {
  // points on same row, 4 tiles apart in X, grid cellPx=50 offX=10 offY=20
  const g = calibrate({ x: 60, y: 70 }, { x: 260, y: 72 }, 4, 0);
  assert.equal(g.cellPx, 50);
  assert.equal(g.offX, 10);
  assert.equal(g.offY, 20);
});

test('calibrate: diagonal points average both axis estimates', () => {
  // 4 tiles across (200px → 50) and 2 tiles down (110px → 55) → 52.5
  const g = calibrate({ x: 60, y: 70 }, { x: 260, y: 180 }, 4, 2);
  assert.equal(g.cellPx, 52.5);
});

test('calibrate: Y-axis only (points on one column)', () => {
  const g = calibrate({ x: 60, y: 70 }, { x: 61, y: 270 }, 0, 4);
  assert.equal(g.cellPx, 50);
});

test('calibrate rejects invalid input with null', () => {
  const p1 = { x: 60, y: 70 }, p2 = { x: 260, y: 72 };
  assert.equal(calibrate(p1, p2, 0, 0), null);      // both counts cleared
  assert.equal(calibrate(p1, p2, -4, -1), null);    // negative
  assert.equal(calibrate(p1, p2, NaN, NaN), null);
  assert.equal(calibrate(p1, { x: 60.4, y: 70.2 }, 4, 4), null); // near-identical points
  assert.equal(calibrate(p1, p2, 0, 4), null);      // Y count given but points share a row
});

test('distanceFt is 0 within one square', () => {
  assert.equal(distanceFt({ x: 11, y: 21 }, { x: 59, y: 69 }, grid), 0); // both in cell 0_0
});

test('clampToRevealed blocks moves into fogged cells', () => {
  const revealed = new Set(['1_1']);
  const last = { x: 70, y: 80 }; // inside cell 1_1
  assert.deepEqual(clampToRevealed(75, 85, last, grid, revealed), { x: 75, y: 85 });
  assert.deepEqual(clampToRevealed(200, 200, last, grid, revealed), { x: 70, y: 80 });
});

const map = { x: 0, y: 0, w: 1000, h: 1000 };
test('the border is a set size, and smaller only in a small window', () => {
  assert.equal(borderFor(1280, 720), 124);
  assert.equal(borderFor(2560, 1440), 124);
  assert.equal(borderFor(360, 700), 90);
});

test('clampView stops one border past each edge of the map, at any zoom', () => {
  // viewport 800×600, map 1000×1000 at zoom 1: pan stays in [-324, 124] × [-524, 124]
  assert.deepEqual(clampView({ panX: 500, panY: 300, zoom: 1 }, 800, 600, map), { panX: 124, panY: 124, zoom: 1 });
  assert.deepEqual(clampView({ panX: -900, panY: -900, zoom: 1 }, 800, 600, map), { panX: -324, panY: -524, zoom: 1 });
  assert.deepEqual(clampView({ panX: -100, panY: 60, zoom: 1 }, 800, 600, map), { panX: -100, panY: 60, zoom: 1 });
  assert.deepEqual(clampView({ panX: 500, panY: 300, zoom: 3 }, 800, 600, map), { panX: 124, panY: 124, zoom: 3 });
});

test('clampView centres an axis where the map and its border are smaller than the viewport', () => {
  // map 1000×1000 at zoom 0.4 = 400×400 in an 800×600 viewport: 648 of 800 wide, 648 of 600 high
  assert.deepEqual(clampView({ panX: -50, panY: 300, zoom: 0.4 }, 800, 600, map), { panX: 200, panY: 124, zoom: 0.4 });
});

test('clampView leaves the view alone before a map loads', () => {
  const v = { panX: 40, panY: 40, zoom: 0.4 };
  assert.equal(clampView(v, 800, 600, null), v);
  assert.equal(clampView(v, 800, 600, { x: 0, y: 0, w: 0, h: 0 }), v);
});

test('clampView keeps to an area inside the map: a player pans one border past what is revealed', () => {
  const area = { x: 400, y: 200, w: 1000, h: 300 };
  // x: wider than the window, so its border stops the pan; y: smaller, so it is centred
  assert.deepEqual(clampView({ panX: 0, panY: 0, zoom: 1 }, 800, 600, area), { panX: -276, panY: -50, zoom: 1 });
  assert.deepEqual(clampView({ panX: -5000, panY: 0, zoom: 1 }, 800, 600, area), { panX: -724, panY: -50, zoom: 1 });
  // the same at another zoom: the area's left edge sits 124 px into the window
  assert.equal(clampView({ panX: 0, panY: 0, zoom: 2 }, 800, 600, area).panX, 124 - 800);
});

test('fitZoom: the whole area and its border just fit, and never closer than the closest zoom', () => {
  assert.equal(fitZoom(1048, 848, { x: 0, y: 0, w: 1600, h: 600 }), 0.5);
  assert.equal(fitZoom(1048, 848, { x: 90, y: 50, w: 100, h: 200 }), 3);
  assert.equal(fitZoom(1048, 848, { x: 0, y: 0, w: 50, h: 50 }), 4);
});
