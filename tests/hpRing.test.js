import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringDash, ringSvg, ringColor, RING_RADIUS, enemyRingSvg } from '../js/hpRing.js';

const C = 2 * Math.PI * RING_RADIUS;

test('ringDash: full, partial, empty, and out-of-range HP', () => {
  assert.deepEqual(ringDash(38, 38), [C, C]);
  assert.deepEqual(ringDash(19, 38), [C / 2, C]);
  assert.deepEqual(ringDash(0, 38), [0, C]);
  assert.deepEqual(ringDash(50, 38), [C, C]);   // overheal never overdraws
  assert.deepEqual(ringDash(-3, 38), [0, C]);
  assert.deepEqual(ringDash(5, 0), [0, C]);     // no max: empty ring
});

test('ringSvg: starts at 12 o\'clock, rejects non-hex colours, red track at 0 HP', () => {
  const svg = ringSvg(19, 38, '#3366ff');
  assert.match(svg, /rotate\(-90 50 50\)/);
  assert.match(svg, /stroke="#3366ff" stroke-width/);
  assert.match(ringSvg(10, 38, 'red" onload="x'), /stroke="#52c46a"/);
  assert.match(ringSvg(0, 38, '#3366ff'), /stroke="#e05050" stroke-opacity/);
});

test('ringColor: its own, or green when it has none or it is no colour', () => {
  assert.equal(ringColor('#3366ff'), '#3366ff');
  for (const bad of [undefined, null, 'red', '#fff', '#3366ff;x']) assert.equal(ringColor(bad), '#52c46a');
});

test('enemyRingSvg: a full black ring; health only when given', () => {
  assert.match(enemyRingSvg(), /stroke="#000"/);
  assert.doesNotMatch(enemyRingSvg(), /dasharray/);
  assert.match(enemyRingSvg({ cur: 5, max: 10 }), new RegExp(`stroke-dasharray="${(C / 2).toFixed(2)} `));
  assert.match(enemyRingSvg({ cur: '"><img>', max: 10 }), /stroke-dasharray="(NaN|0\.00) /); // never the text itself
});
