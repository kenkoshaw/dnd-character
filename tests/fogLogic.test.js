import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strokeModeFor, paint, unpaint, fogUpdates, revealedArea, allCellKeys, cellsBetween, brushWheel, clampBrush } from '../js/fogLogic.js';

test('strokeModeFor: press hides, Ctrl or ⌘ + press reveals', () => {
  assert.equal(strokeModeFor({ ctrlKey: false, metaKey: false }), 'addFog');
  assert.equal(strokeModeFor({ ctrlKey: true, metaKey: false }), 'removeFog');
  assert.equal(strokeModeFor({ ctrlKey: false, metaKey: true }), 'removeFog');
});

test('paint: hides or reveals in the set, reports only what changed, and unpaint takes it back', () => {
  const revealed = new Set(['0_0', '1_0']);
  const hidden = paint('addFog', ['0_0', '2_0'], revealed);
  assert.deepEqual(hidden, ['0_0']);
  assert.deepEqual([...revealed], ['1_0']);
  const shown = paint('removeFog', ['1_0', '3_0'], revealed);
  assert.deepEqual(shown, ['3_0']);
  unpaint('removeFog', shown, revealed);
  unpaint('addFog', hidden, revealed);
  assert.deepEqual([...revealed].sort(), ['0_0', '1_0']);
});

test('fogUpdates: only the difference, so an unfinished or undone change writes nothing', () => {
  assert.deepEqual(fogUpdates(new Set(['0_0', '1_0']), new Set(['1_0', '2_0'])), { '0_0': null, '2_0': true });
  assert.deepEqual(fogUpdates(new Set(['0_0']), new Set(['0_0'])), {});
});

test('revealedArea: a box round everything revealed, cut off at the map edge, null when nothing is', () => {
  const g = { cellPx: 50, offX: 10, offY: 0 };
  assert.equal(revealedArea(new Set(), g, 500, 400), null);
  assert.equal(revealedArea(new Set(['1_1']), null, 500, 400), null);
  assert.deepEqual(revealedArea(new Set(['1_1']), g, 500, 400), { x: 60, y: 50, w: 50, h: 50 });
  assert.deepEqual(revealedArea(new Set(['1_1', '3_4']), g, 500, 400), { x: 60, y: 50, w: 150, h: 200 });
  assert.deepEqual(revealedArea(new Set(['-1_0']), g, 500, 400), { x: 0, y: 0, w: 10, h: 50 });
  assert.equal(revealedArea(new Set(['40_40']), g, 500, 400), null, 'squares off the map show nothing');
  assert.deepEqual(revealedArea(new Set(allCellKeys(g, 500, 400)), g, 500, 400), { x: 0, y: 0, w: 500, h: 400 });
});

test('allCellKeys covers every cell overlapping the map, including offset edges', () => {
  const grid = { cellPx: 50, offX: 10, offY: 0 };
  const keys = allCellKeys(grid, 100, 50); // map 100x50 px
  // x: cells -1 (0..10), 0 (10..60), 1 (60..100) ; y: row 0 only
  assert.deepEqual(keys.sort(), ['-1_0', '0_0', '1_0'].sort());
});

test('cellsBetween: a fast drag fills every cell on the way, both ends included', () => {
  const keys = (a, b) => cellsBetween(a, b).map(c => `${c.col}_${c.row}`);
  assert.deepEqual(keys({ col: 2, row: 3 }, { col: 2, row: 3 }), ['2_3']);
  assert.deepEqual(keys({ col: 0, row: 0 }, { col: 4, row: 0 }), ['0_0', '1_0', '2_0', '3_0', '4_0']);
  assert.deepEqual(keys({ col: 3, row: 1 }, { col: 3, row: -2 }), ['3_1', '3_0', '3_-1', '3_-2']);
  assert.deepEqual(keys({ col: 0, row: 0 }, { col: 3, row: 3 }), ['0_0', '1_1', '2_2', '3_3']);
  // a shallow slope: one cell per column, never a gap
  const shallow = cellsBetween({ col: 0, row: 0 }, { col: 6, row: 2 });
  assert.equal(shallow.length, 7);
  for (let i = 1; i < shallow.length; i++) {
    assert.equal(shallow[i].col - shallow[i - 1].col, 1);
    assert.ok(Math.abs(shallow[i].row - shallow[i - 1].row) <= 1);
  }
});

test('brushWheel: one size per mouse notch, up grows', () => {
  const notch = dy => ({ deltaX: 0, deltaY: dy, deltaMode: 0 });
  assert.deepEqual(brushWheel(notch(-120), 0, false), { steps: 1, rest: 0 });
  assert.deepEqual(brushWheel(notch(120), 5, false), { steps: -1, rest: 0 });
  assert.deepEqual(brushWheel({ deltaX: 0, deltaY: -3, deltaMode: 1 }, 0, false), { steps: 1, rest: 0 }); // Firefox: lines
});

test('brushWheel: a trackpad swipe adds up, and nothing is lost between events', () => {
  let rest = 0, steps = 0;
  for (let i = 0; i < 10; i++) {
    const r = brushWheel({ deltaX: 0, deltaY: 6, deltaMode: 0 }, rest, true); // fingers up, natural scrolling
    rest = r.rest; steps += r.steps;
  }
  assert.equal(steps, 2);
  assert.equal(rest, 12);
  assert.equal(brushWheel({ deltaX: 0, deltaY: -30, deltaMode: 0 }, 0, true).steps, -1);
});

test('clampBrush keeps 1 to 15', () => {
  assert.deepEqual([0, 1, 7.4, 15, 99, NaN].map(clampBrush), [1, 1, 7, 15, 15, 1]);
});
