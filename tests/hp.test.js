import { test } from 'node:test';
import assert from 'node:assert/strict';
import { typedAmount, typedPoints, changeHp, changeSheetHp } from '../js/hp.js';
import { effective } from '../js/ddb.js';

test('typedAmount: whole numbers with or without a sign', () => {
  assert.deepEqual(['7', ' +3 ', '-5', '0', '', '2.5', 'abc', null].map(typedAmount), [7, 3, -5, null, null, null, null, null]);
});

test('changeHp: never above max or below 0', () => {
  assert.deepEqual(changeHp({ cur: 7, max: 10 }, -3), { cur: 4, max: 10 });
  assert.deepEqual(changeHp({ cur: 7, max: 10 }, 50), { cur: 10, max: 10 });
  assert.deepEqual(changeHp({ cur: 7, max: 10 }, -99), { cur: 0, max: 10 });
  assert.deepEqual(changeHp({ cur: 'x', max: 10 }, 2), { cur: 2, max: 10 });
});

test('typedPoints: 0 counts, signs and blanks do not', () => {
  assert.deepEqual(['0', ' 12 ', 7, '', '-3', '+3', '2.5', '12345', null].map(typedPoints), [0, 12, 7, null, null, null, null, null, null]);
});

test('changeSheetHp: temporary points go first, a corrected max counts, never below 0 or above max', () => {
  const hp = { cur: 20, max: 30, temp: 5 };
  const change = (n, overrides, from = hp) => changeSheetHp(from, effective({ hp: from, overrides }), n);
  assert.deepEqual(change(-3), { cur: 20, max: 30, temp: 2 });
  assert.deepEqual(change(-8), { cur: 17, max: 30, temp: 0 });
  assert.deepEqual(change(-99), { cur: 0, max: 30, temp: 0 });
  assert.deepEqual(change(99), { cur: 30, max: 30, temp: 5 });
  assert.deepEqual(change(99, { hpMax: 40 }), { cur: 40, max: 30, temp: 5 });
  assert.equal(changeSheetHp(undefined, effective(undefined), -3), null);
});
