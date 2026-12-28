import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONDITIONS, newCondition, clockNow, roundsLeft, activeConditions, endedConditions, overUpdates, startUpdates, leftText,
} from '../js/conditions.js';
import { conditionIcon, conditionsSvg, conditionClasses } from '../js/conditionArt.js';

const at = (round, i, id = 'b1') => ({ id, phase: 'turns', mapId: 'm1', turn: { round, i } });

test('newCondition: until removed, waiting for a battle, or counting', () => {
  assert.equal(newCondition(null), true);
  assert.equal(newCondition(0), true);
  assert.deepEqual(newCondition(3), { rounds: 3 });
  assert.deepEqual(newCondition(3, clockNow(at(2, 1))), { rounds: 3, clock: { battle: 'b1', round: 2, i: 1 } });
  assert.equal(clockNow({ id: 'b1', phase: 'initiative' }), null);
  assert.equal(clockNow(null), null);
});

test('roundsLeft: a round is over when the order is back at the turn it began in', () => {
  const c = newCondition(2, clockNow(at(1, 1)));
  const left = (round, i) => roundsLeft(c, at(round, i));
  assert.deepEqual([left(1, 1), left(1, 2), left(2, 0)], [2, 2, 2]);
  assert.deepEqual([left(2, 1), left(3, 0)], [1, 1]);
  assert.deepEqual([left(3, 1), left(9, 0)], [0, 0]);
});

test('roundsLeft: no end, not begun, and a battle that is over', () => {
  const c = newCondition(5, clockNow(at(1, 0)));
  assert.equal(roundsLeft(true, at(9, 0)), null);
  assert.equal(roundsLeft({ rounds: 5 }, at(9, 0)), 5);
  assert.equal(roundsLeft(c, null), 0);
  assert.equal(roundsLeft(c, at(1, 0, 'b2')), 0, 'the next battle is another one');
  assert.equal(roundsLeft({ rounds: '<b>' }, null), null, 'nonsense counts as no end');
});

test('activeConditions: known ones only, in the order of the list', () => {
  const stored = { stunned: newCondition(1, clockNow(at(1, 0))), blinded: true, '<img>': true };
  assert.deepEqual(activeConditions(stored, at(1, 1)).map(c => [c.key, c.left]), [['blinded', null], ['stunned', 1]]);
  assert.deepEqual(activeConditions(stored, at(2, 0)).map(c => c.key), ['blinded']);
  assert.deepEqual(activeConditions(undefined, null), []);
});

test('what ran out, what to clear away, what to start', () => {
  const stored = { stunned: newCondition(1, clockNow(at(1, 0))), poisoned: { rounds: 4 }, prone: true };
  assert.deepEqual(endedConditions(stored, at(1, 1), at(2, 0)).map(c => c.key), ['stunned']);
  assert.deepEqual(endedConditions(stored, at(2, 0), at(2, 1)), []);
  assert.deepEqual(endedConditions(stored, at(1, 1), null).map(c => c.key), ['stunned']);
  assert.deepEqual(overUpdates(stored, at(2, 0)), { stunned: null });
  assert.deepEqual(startUpdates(stored, { battle: 'b1', round: 1, i: 0 }), { 'poisoned/clock': { battle: 'b1', round: 1, i: 0 } });
  assert.deepEqual([leftText(null), leftText(1), leftText(3)], ['', '1 round left', '3 rounds left']);
});

test('every condition has a picture; a token shows three badges at most', () => {
  for (const c of CONDITIONS) assert.doesNotMatch(conditionIcon(c), /undefined|NaN/, c.key);
  const all = activeConditions(Object.fromEntries(CONDITIONS.map(c => [c.key, true])), null);
  assert.match(conditionsSvg(all), new RegExp(`\\+${CONDITIONS.length - 2}<`));
  assert.equal(conditionsSvg([]), '');
  assert.deepEqual(conditionClasses([]), []);
  assert.deepEqual(conditionClasses(all.slice(0, 1)), ['conditioned', 'is-blinded']);
});
