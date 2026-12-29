import test from 'node:test';
import assert from 'node:assert/strict';
import { toGray, detectGrid, detectWalls, gridsDisagree } from '../js/mapFinder.js';

// A small drawing board: a picture as the finder gets it.
function picture(width, height, paper = 255) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const box = (x, y, w, h, v) => {
    for (let j = Math.max(0, y); j < Math.min(height, y + h); j++) for (let i = Math.max(0, x); i < Math.min(width, x + w); i++) data.fill(v, (j * width + i) * 4, (j * width + i) * 4 + 3);
  };
  box(0, 0, width, height, paper);
  return { data, width, height, box };
}
const lines = (p, cell, offX, offY, v, x0 = 0, x1 = p.width) => {
  for (let x = offX; x < x1; x += cell) if (x >= x0) p.box(Math.round(x), 0, 1, p.height, v);
  for (let y = offY; y < p.height; y += cell) p.box(x0, Math.round(y), x1 - x0, 1, v);
};
// A wall on the grid's edges: solid, or two outlines with hatching between.
const wall = (p, cell, off, kind, col, row, len, hatched) => {
  const x = off + col * cell, y = off + row * cell, n = len * cell;
  const bar = (a, b, v) => (kind === 'h' ? p.box(x - 5, y + a, n + 10, b, v) : p.box(x + a, y - 5, b, n + 10, v));
  if (!hatched) { bar(-3, 6, 10); return; }
  bar(-7, 14, 255); bar(-7, 3, 10); bar(4, 3, 10);
  for (let t = 0; t < n; t += 6) for (let i = -4; i < 4; i++) (kind === 'h' ? p.box(x + t + i, y + i, 2, 1, 10) : p.box(x + i, y + t + i, 1, 2, 10));
};
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('a faint printed grid is found, to a fraction of a pixel', () => {
  for (const [cell, offX, offY, paper, line] of [[40, 13, 27, 255, 200], [36.9, 18, 5, 235, 180], [50, 0, 0, 60, 45], [45, 9, 30, 60, 90]]) {
    const p = picture(900, 640, paper);
    lines(p, cell, offX, offY, line);
    const g = detectGrid(toGray(p));
    assert.ok(g.sure, `${cell}: ${g.score}`);
    near(g.cellPx, cell, 0.06);
    for (const [got, want] of [[g.offX, offX + 0.5], [g.offY, offY + 0.5]]) { const d = Math.abs(got - want) % cell; near(Math.min(d, cell - d), 0, 1); }
  }
});

test('no grid is claimed where there is none', () => {
  const plain = picture(700, 500), boxes = picture(700, 500);
  for (const [x, y, w, h] of [[50, 60, 90, 40], [213, 97, 31, 77], [400, 300, 120, 55], [560, 41, 47, 200], [111, 371, 200, 33]]) { boxes.box(x, y, w, h, 20); boxes.box(x + 3, y + 3, w - 6, h - 6, 255); }
  assert.equal(detectGrid(toGray(plain)).sure, false);
  assert.equal(detectGrid(toGray(boxes)).sure, false);
});

test('two floors on grids that don’t meet are noticed', () => {
  const split = picture(1000, 600), one = picture(1000, 600);
  lines(split, 40, 10, 10, 190, 0, 480);
  lines(split, 40, 550, 10, 190, 520, 1000); // half a square off;
  lines(one, 40, 10, 10, 190);
  assert.equal(gridsDisagree(toGray(split)), true);
  assert.equal(gridsDisagree(toGray(one)), false);
});

for (const hatched of [false, true]) {
  test(`a room's ${hatched ? 'hatched' : 'solid'} walls are found with the door in them, a crate and a pillar are not`, () => {
    const p = picture(800, 640), cell = 40, off = 20;
    lines(p, cell, off, off, 200);
    wall(p, cell, off, 'h', 3, 2, 8, hatched); wall(p, cell, off, 'h', 3, 10, 8, hatched);
    wall(p, cell, off, 'v', 3, 2, 8, hatched); wall(p, cell, off, 'v', 11, 2, 8, hatched);
    // a door: a white box with a thin outline, over one square of the right wall
    p.box(off + 11 * cell - 9, off + 5 * cell, 18, cell, 10); p.box(off + 11 * cell - 7, off + 5 * cell + 2, 14, cell - 4, 255);
    p.box(off + 5 * cell, off + 5 * cell, 40, 40, 10); p.box(off + 5 * cell + 2, off + 5 * cell + 2, 36, 36, 255); // a crate, on the lines
    p.box(off + 8 * cell - 6, off + 7 * cell - 6, 12, 12, 10); // a pillar
    const { walls, openings } = detectWalls(toGray(p), { cellPx: cell, offX: off, offY: off });
    const want = [];
    for (let i = 0; i < 8; i++) want.push(`h_${3 + i}_2`, `h_${3 + i}_10`, `v_3_${2 + i}`, `v_11_${2 + i}`);
    assert.deepEqual([...walls].sort(), want.filter(k => k !== 'v_11_5').sort());
    assert.deepEqual([...openings], ['v_11_5']);
  });
}

test('white rooms in solid black: the walls are where the black begins', () => {
  const p = picture(800, 640, 10), cell = 40;
  p.box(3 * cell, 3 * cell, 5 * cell, 4 * cell, 255);
  const { walls } = detectWalls(toGray(p), { cellPx: cell, offX: 0, offY: 0 });
  assert.equal(walls.size, 0); // mostly black: a dark picture, left alone
  p.box(8 * cell, 0, 12 * cell, 640, 255); p.box(9 * cell, 3 * cell, 2 * cell, 5 * cell, 10);
  const lit = detectWalls(toGray(p), { cellPx: cell, offX: 0, offY: 0 }).walls;
  for (const k of ['h_3_3', 'h_7_7', 'v_3_4', 'v_9_4', 'v_11_7', 'h_10_8']) assert.ok(lit.has(k), k);
});

test('dark pictures, tiny squares and a few loose strokes give no walls', () => {
  const dark = picture(600, 400, 60), loose = picture(600, 400);
  wall(dark, 40, 0, 'h', 2, 2, 10); wall(loose, 40, 0, 'h', 2, 2, 5);
  assert.equal(detectWalls(toGray(dark), { cellPx: 40, offX: 0, offY: 0 }).walls.size, 0);
  assert.equal(detectWalls(toGray(loose), { cellPx: 40, offX: 0, offY: 0 }).walls.size, 0);
  assert.equal(detectWalls(toGray(loose), { cellPx: 2, offX: 0, offY: 0 }).walls.size, 0);
});
