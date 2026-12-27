import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drift, driftAt, driftDone, driftMs } from '../js/drift.js';

test('driftMs: longer for a longer way, within limits', () => {
  assert.equal(driftMs(10, 50), 300);
  assert.equal(driftMs(250, 50), 600);
  assert.equal(driftMs(5000, 50), 900);
  assert.equal(driftMs(100, 0), 300);
});

test('driftAt: a straight line from the old place to the new one', () => {
  const d = drift({ x: 0, y: 0 }, { x: 250, y: 500 }, 50, 1000);
  assert.deepEqual(driftAt(d, 1000), { x: 0, y: 0 });
  let last = -1;
  for (let t = 1000; t < 1000 + d.ms; t += 50) {
    const p = driftAt(d, t);
    assert.ok(Math.abs(p.y - 2 * p.x) < 1e-9); // on the line
    assert.ok(p.x > last);                     // always onwards
    last = p.x;
    assert.equal(driftDone(d, t), false);
  }
  assert.deepEqual(driftAt(d, 1000 + d.ms), { x: 250, y: 500 });
  assert.deepEqual(driftAt(d, 99999), { x: 250, y: 500 });
  assert.equal(driftDone(d, 1000 + d.ms), true);
});

test('a second move on the way goes on from where the token has got to', () => {
  const first = drift({ x: 0, y: 0 }, { x: 200, y: 0 }, 50, 0);
  const mid = driftAt(first, 100);
  const second = drift(mid, { x: 0, y: 200 }, 50, 100);
  assert.deepEqual(driftAt(second, 100), mid);
});
