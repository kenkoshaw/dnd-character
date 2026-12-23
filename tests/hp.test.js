import { test } from 'node:test';
import assert from 'node:assert/strict';
import { typedAmount, changeHp } from '../js/hp.js';

test('typedAmount: whole numbers with or without a sign', () => {
  assert.deepEqual(['7', ' +3 ', '-5', '0', '', '2.5', 'abc', null].map(typedAmount), [7, 3, -5, null, null, null, null, null]);
});

test('changeHp: never above max or below 0', () => {
  assert.deepEqual(changeHp({ cur: 7, max: 10 }, -3), { cur: 4, max: 10 });
  assert.deepEqual(changeHp({ cur: 7, max: 10 }, 50), { cur: 10, max: 10 });
  assert.deepEqual(changeHp({ cur: 7, max: 10 }, -99), { cur: 0, max: 10 });
  assert.deepEqual(changeHp({ cur: 'x', max: 10 }, 2), { cur: 2, max: 10 });
});
