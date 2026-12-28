import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPin, kindOf, pinList, shortText, npcAt, pinPlaces, TITLE_MAX, TEXT_MAX } from '../js/pins.js';

test('what was typed is tidied up, and a pin without a title is called after its kind', () => {
  assert.deepEqual(cleanPin({ kind: 'trap', title: '  Pit ', text: ' DC 15\n' }), { kind: 'trap', title: 'Pit', text: 'DC 15' });
  assert.deepEqual(cleanPin({ kind: 'loot' }), { kind: 'loot', title: 'Loot', text: '' });
  assert.equal(cleanPin({ kind: 'nonsense' }).kind, 'note');
  const long = cleanPin({ kind: 'note', title: 'x'.repeat(999), text: 'y'.repeat(9999) });
  assert.deepEqual([long.title.length, long.text.length], [TITLE_MAX, TEXT_MAX]);
  assert.equal(kindOf(undefined).id, 'note');
});

test('the list is in the order they were made', () => {
  assert.deepEqual(pinList({ b: { at: 2 }, a: { at: 1 } }).map(p => p.id), ['a', 'b']);
  assert.deepEqual(pinList(null), []);
});

test('a long note is cut short on hover', () => {
  assert.equal(shortText('short'), 'short');
  assert.ok(shortText('z'.repeat(2000)).endsWith('…'));
  assert.ok(shortText('z'.repeat(2000)).length < 300);
});

const monsters = { gob: { x: 100, y: 100, size: 1 }, ogre: { x: 150, y: 100, size: 2 } };

test('a pin sticks to the NPC under it, the nearest when they overlap', () => {
  assert.equal(npcAt({ x: 90, y: 100 }, monsters, 50), 'gob');
  assert.equal(npcAt({ x: 122, y: 100 }, monsters, 50), 'gob'); // on the ogre as well
  assert.equal(npcAt({ x: 190, y: 100 }, monsters, 50), 'ogre');
  assert.equal(npcAt({ x: 400, y: 400 }, monsters, 50), null);
  assert.equal(npcAt({ x: 0, y: 0 }, null, 50), null);
});

test('a pin on an NPC goes along with it, and is back in its place without it', () => {
  const list = [{ id: 'free', x: 5, y: 6 }, { id: 'one', x: 1, y: 2, npc: 'gob' }, { id: 'two', x: 1, y: 2, npc: 'gob' }];
  const at = pinPlaces(list, monsters, 50);
  assert.deepEqual(at.free, { x: 5, y: 6, npc: null });
  assert.equal(at.one.npc, 'gob');
  assert.notEqual(at.one.x, at.two.x); // both can be clicked
  const moved = pinPlaces(list, { gob: { x: 300, y: 100, size: 1 } }, 50);
  assert.equal(moved.one.x - at.one.x, 200);
  assert.deepEqual(pinPlaces(list, {}, 50).one, { x: 1, y: 2, npc: null });
});
