import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_KEYS, cleanActionKey, actionKeys, actionKeyWrites } from '../js/actionKeys.js';

const plan = (ids, saved) => [...actionKeys(ids, saved).values()].join('');

test('actions get q, w, e, r, t, y in their order', () => {
  assert.equal(plan(['a', 'b', 'c', 'd', 'e', 'f']), 'qwerty');
  assert.equal(plan([]), '');
});

test('keys that already do something are left out', () => {
  assert.equal(ACTION_KEYS.slice(0, 12).join(''), 'qwertyuioasd');
  for (const k of ['v', 'l', 'C', 'p', '?', 'Escape', ' ', '', null, undefined, 7]) assert.equal(cleanActionKey(k), null);
  assert.equal(cleanActionKey('K'), 'k');
  assert.equal(cleanActionKey('3'), '3');
});

test('a chosen key swaps with the action that had it; the rest stay', () => {
  assert.equal(plan(['a', 'b', 'c', 'd'], { c: 'q' }), 'ewqr');
  assert.equal(plan(['a', 'b', 'c'], { b: 'k' }), 'qke');
  assert.equal(plan(['a', 'b'], { a: 'p', gone: 'w' }), 'qw'); // no good, or of an action that is gone
  assert.equal(plan(['a', 'b', 'c'], { a: 'x', b: 'x' }), 'xwe');
});

test('no key twice, and more actions than keys leaves the last without', () => {
  const ids = Array.from({ length: ACTION_KEYS.length + 3 }, (_, i) => `a${i}`);
  const keys = actionKeys(ids, { a5: 'q', a7: 'w' });
  assert.equal(new Set(keys.values()).size, ACTION_KEYS.length);
  assert.equal(keys.size, ACTION_KEYS.length);
});

test('choosing a key takes it from the action that had chosen it', () => {
  assert.deepEqual(actionKeyWrites({ a: 'x', b: 'k' }, 'c', 'x'), { c: 'x', a: null });
  assert.deepEqual(actionKeyWrites(null, 'c', 'x'), { c: 'x' });
  assert.deepEqual(actionKeyWrites({ c: 'x' }, 'c', null), { c: null });
});
