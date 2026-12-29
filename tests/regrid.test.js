import test from 'node:test';
import assert from 'node:assert/strict';
import { regridCells, regridWalls, regrid, regridBack, bySquare, sameSquares, regridPortals } from '../js/regrid.js';
import { allCellKeys } from '../js/fogLogic.js';
import { wallKeysBetween } from '../js/walls.js';

const grid = (cellPx, offX = 0, offY = 0) => ({ cellPx, offX, offY });
const size = { w: 1000, h: 600 };
const on = keys => Object.fromEntries(keys.map(k => [k, true]));
const keys = o => Object.keys(o).sort();

test('sameSquares: only size and offsets count', () => {
  assert.ok(sameSquares({ ...grid(50), color: '#000' }, { ...grid(50), color: '#fff' }));
  assert.ok(!sameSquares(grid(50), grid(50, 0.5)));
});

test('squares keep their place when the offset wraps round and every number shifts by one', () => {
  assert.deepEqual(regridCells({ '3_2': 'blue' }, grid(50, 0, 0), grid(50, 49, 49), size), { '2_1': 'blue' });
});

test('squares keep their place when the size changes', () => {
  // 100..200 across, 0..100 down: four old squares, one new one
  assert.deepEqual(regridCells(on(['2_0', '3_0', '2_1', '3_1']), grid(50), grid(100), size), { '1_0': true });
  assert.deepEqual(keys(regridCells({ '1_0': true }, grid(100), grid(50), size)), ['2_0', '2_1', '3_0', '3_1']);
});

test('a map that was wholly open or wholly hidden stays so, slivers at the edge included', () => {
  for (const to of [grid(50, 49, 1), grid(37.3, 12, 30), grid(71, 70, 70)]) {
    const all = on(allCellKeys(grid(50), size.w, size.h));
    assert.deepEqual(keys(regridCells(all, grid(50), to, size)), allCellKeys(to, size.w, size.h).sort());
    assert.deepEqual(regridCells({}, grid(50), to, size), {});
  }
});

test('walls: a closed room stays closed on a coarser and a finer grid', () => {
  const room = on([
    ...wallKeysBetween({ col: 2, row: 2 }, { col: 8, row: 2 }), ...wallKeysBetween({ col: 8, row: 2 }, { col: 8, row: 7 }),
    ...wallKeysBetween({ col: 2, row: 7 }, { col: 8, row: 7 }), ...wallKeysBetween({ col: 2, row: 2 }, { col: 2, row: 7 }),
  ]);
  for (const to of [grid(70, 10, 20), grid(33, 5, 0), grid(50, 49, 49)]) {
    const moved = Object.keys(regridWalls(room, grid(50), to));
    const ends = {}; // every corner of a closed line has two walls at it
    for (const k of moved) {
      const [kind, c, r] = k.split('_'), col = Number(c), row = Number(r);
      for (const p of [`${col},${row}`, kind === 'h' ? `${col + 1},${row}` : `${col},${row + 1}`]) ends[p] = (ends[p] || 0) + 1;
    }
    assert.ok(moved.length > 0);
    assert.ok(Object.values(ends).every(n => n === 2), JSON.stringify(ends));
  }
  assert.equal(Object.keys(regridWalls(room, grid(50), grid(50, 49, 49))).length, Object.keys(room).length);
});

test('walls: a door much shorter than a new square is not lost', () => {
  assert.deepEqual(regridWalls({ h_4_2: true }, grid(20), grid(100)), { h_0_0: true });
  assert.deepEqual(regridWalls({ v_5_1: true }, grid(20), grid(100)), { v_1_0: true });
});

test('windows stay windows on another grid, and none is lost', () => {
  const wall = { ...on(wallKeysBetween({ col: 2, row: 4 }, { col: 12, row: 4 })), h_5_4: 'window' };
  const panes = o => Object.keys(o).filter(k => o[k] === 'window');
  assert.deepEqual(panes(regridWalls(wall, grid(50), grid(50, 49, 49))), ['h_4_3']);
  assert.deepEqual(panes(regridWalls(wall, grid(50), grid(25))), ['h_10_8', 'h_11_8']);
  for (let px = 20; px < 240; px += 7) {
    const moved = regridWalls(wall, grid(50), grid(px, 3, 5));
    assert.ok(panes(moved).length >= 1, `${px}`);
    assert.deepEqual(keys(moved), keys(regridWalls(on(keys(wall)), grid(50), grid(px, 3, 5)))); // the wall itself is as before
  }
  assert.deepEqual(regridWalls({ h_4_2: 'window' }, grid(20), grid(100)), { h_0_0: 'window' });
});

test('a prepared reveal never ends up without squares', () => {
  const stored = bySquare('m', { reveals: { r: { name: 'Ambush', cells: { '0_0': true } }, npcs: { name: 'x' } } });
  assert.deepEqual(regrid(stored, grid(20), grid(100), size), {
    'maps/m/fog': null, 'maps/m/walls': null, 'maps/m/tints': null, 'reveals/m/r/cells': { '0_0': true },
  });
});

test('back again: untouched things get exactly what they had, later ones go along', () => {
  const old = grid(50), now = grid(100);
  const before = bySquare('m', { fog: on(['2_0']), walls: { h_0_1: true }, reveals: { gone: { cells: on(['1_1']) } } });
  const written = regrid(before, old, now, size);
  const today = { ...written, 'maps/m/walls': { ...written['maps/m/walls'], h_4_2: true } };
  delete today['reveals/m/gone/cells'];
  const back = regridBack({ before, written, now: today, grid: now, old, size });
  assert.deepEqual(back['maps/m/fog'], before['maps/m/fog']);
  assert.ok(back['maps/m/walls'].h_8_4 && back['maps/m/walls'].h_9_4);
  assert.ok(!('reveals/m/gone/cells' in back)); // deleted since: not brought back
});

test('portals move with their walls, stay walls, and never share an edge', () => {
  const a = { pair: 'p', side: 1, to: 'm' }, b = { pair: 'q', side: -1, to: 'm' };
  const stored = bySquare('m', { walls: { h_2_2: true, h_3_2: true }, portals: { h_2_2: a, h_3_2: b } });
  const finer = regrid(stored, grid(50), grid(25), size);
  assert.deepEqual(Object.values(finer['maps/m/portals']), [a, b]);
  const coarser = regrid(stored, grid(50), grid(100), size);
  assert.deepEqual(coarser['maps/m/portals'], { h_1_1: a, h_2_1: b });
  for (const out of [finer, coarser])
    for (const key of Object.keys(out['maps/m/portals'])) assert.ok(out['maps/m/walls'][key], key);
  const back = regridBack({ before: stored, written: coarser, now: coarser, grid: grid(100), old: grid(50), size });
  assert.deepEqual(back, stored);
  assert.deepEqual(Object.keys(regridPortals({ v_3_1: a, v_3_2: b, v_3_3: a }, grid(20), grid(200))).length, 3);
});
