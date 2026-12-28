import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanReveal, revealList, factsText, revealWrites, stillHidden, npcAt, areaPaths, NAME_MAX } from '../js/reveals.js';

const grid = { cellPx: 50, offX: 0, offY: 0 };
const library = { gob: { label: 'Goblin', defaultMaxHp: 7 }, ogre: { label: 'Ogre', defaultMaxHp: 59 } };
const at = (libRef, x, y, size = 1) => ({ libRef, size, x, y });

test('a reveal needs a square or an NPC; a blank name gets a number', () => {
  assert.match(cleanReveal({ name: 'x', cells: new Set(), npcs: {} }).error, /Paint/);
  const { reveal } = cleanReveal({ name: '  ', cells: new Set(['1_2']), npcs: {}, number: 3 });
  assert.deepEqual(reveal, { name: 'Reveal 3', cells: { '1_2': true }, npcs: {} });
  assert.equal(cleanReveal({ name: ` ${'a'.repeat(99)}`, cells: [], npcs: { n: at('gob', 1, 1) } }).reveal.name.length, NAME_MAX);
});

test('the list is in the order they were made, also when the database left out an empty part', () => {
  const list = revealList({ b: { name: 'B', at: 2, cells: { '0_0': true } }, a: { name: 'A', at: 1, npcs: { n: at('gob', 1, 1) } } });
  assert.deepEqual(list.map(r => r.id), ['a', 'b']);
  assert.deepEqual([list[0].cells, list[1].npcs], [{}, {}]);
  assert.deepEqual(revealList(null), []);
});

test('what the list says about one', () => {
  const npcs = { a: at('gob', 0, 0), b: at('ogre', 0, 0), c: at('gob', 0, 0), d: at('gone', 0, 0) };
  assert.equal(factsText({ cells: { '0_0': true, '0_1': true }, npcs }, library), '2 squares · 2 × Goblin, Ogre');
  assert.equal(factsText({ cells: { '0_0': true }, npcs: {} }, library), '1 square');
});

test('revealing writes hidden squares and fresh NPCs, and undo takes back exactly those', () => {
  const reveal = { id: 'r1', name: 'Crypt', at: 5, cells: { '0_0': true, '1_0': true }, npcs: { n1: at('gob', 25, 25), n2: at('gone', 75, 25) } };
  const { writes, undo } = revealWrites({ mapId: 'm', reveal, revealed: new Set(['0_0', '9_9']), library });
  assert.deepEqual(writes, {
    'reveals/m/r1': null,
    'maps/m/fog/1_0': true, // 0_0 was open already
    'maps/m/monsters/n1': { libRef: 'gob', size: 1, x: 25, y: 25, hp: { cur: 7, max: 7 }, hpVisible: false },
  });
  assert.deepEqual(undo, {
    'reveals/m/r1': { name: 'Crypt', at: 5, cells: reveal.cells, npcs: reveal.npcs },
    'maps/m/fog/1_0': null, 'maps/m/monsters/n1': null,
  });
});

test('NPCs that would still stand in the dark', () => {
  const npcs = { a: at('gob', 25, 25), b: at('gob', 75, 25), c: at('gob', 125, 25) };
  assert.deepEqual(stillHidden({ cells: { '0_0': true }, npcs }, new Set(['1_0']), grid), [npcs.c]);
});

test('the NPC under the pointer is the last one placed, within its own size', () => {
  const npcs = { big: at('ogre', 100, 100, 2), small: at('gob', 100, 100, 0.5) };
  assert.equal(npcAt(npcs, 105, 100, 50), 'small');
  assert.equal(npcAt(npcs, 140, 100, 50), 'big');
  assert.equal(npcAt(npcs, 160, 100, 50), null);
});

test('squares side by side share one outline, named at the top left', () => {
  const { fill, outline, corner } = areaPaths(['1_0', '0_0'], grid);
  assert.equal(fill.match(/z/g).length, 2);
  assert.equal(outline.match(/M/g).length, 6); // two on top, two below, one at each end
  assert.deepEqual(corner, { x: 0, y: 0 });
  assert.equal(areaPaths([], grid).corner, null);
});
