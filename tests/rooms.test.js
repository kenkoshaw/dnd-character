import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  roomList, visibleRoomIds, roomOf, fallbackRoomId, pickView, canMoveHere, moveUpdate,
  createUndoStack, undoWrite, reorderIds, orderUpdates, nextOrder, indexFromMaps, clampCrop,
} from '../js/rooms.js';

const index = {
  cave: { name: 'Cave', unlocked: true, order: 1 },
  hall: { name: 'Hall', unlocked: false, order: 0 },
  attic: { name: 'Attic', unlocked: true }, // no order yet → last
};

test('roomList sorts by order, then name; missing order goes last', () => {
  assert.deepEqual(roomList(index, null).map(r => r.id), ['hall', 'cave', 'attic']);
  assert.equal(roomList(index, null)[2].order, Infinity);
});

test('roomList falls back to the legacy active map when there is no index', () => {
  assert.deepEqual(roomList(null, 'm1'), [{ id: 'm1', name: 'Map', unlocked: true, order: 0 }]);
  assert.deepEqual(roomList(null, null), []);
});

test('visibleRoomIds: players see unlocked rooms only, the DM sees all', () => {
  const list = roomList(index, null);
  assert.deepEqual(visibleRoomIds(list, false), ['cave', 'attic']);
  assert.deepEqual(visibleRoomIds(list, true), ['hall', 'cave', 'attic']);
});

test('roomOf uses the character room, else the fallback', () => {
  assert.equal(roomOf({ room: 'cave' }, 'm1'), 'cave');
  assert.equal(roomOf({}, 'm1'), 'm1');
  assert.equal(roomOf({}, null), null);
});

test('fallbackRoomId: legacy map while it exists, else the first unlocked room', () => {
  const list = roomList(index, null); // hall (locked), cave, attic
  assert.equal(fallbackRoomId(list, 'cave'), 'cave');
  assert.equal(fallbackRoomId(list, 'deleted'), 'cave');
  assert.equal(fallbackRoomId(list, null), 'cave');
  assert.equal(fallbackRoomId([], 'm1'), null);
});

test('pickView: a player follows their character into a new room', () => {
  const v = pickView({ isDm: false, visibleIds: ['a', 'b'], current: 'a', charRoom: 'b', prevCharRoom: 'a' });
  assert.equal(v, 'b');
});

test('pickView: a player can look at another open room while their character stays put', () => {
  const v = pickView({ isDm: false, visibleIds: ['a', 'b'], current: 'b', charRoom: 'a', prevCharRoom: 'a' });
  assert.equal(v, 'b');
});

test('pickView: a locked tab sends the player back to their character room', () => {
  const v = pickView({ isDm: false, visibleIds: ['a'], current: 'b', charRoom: 'a', prevCharRoom: 'a' });
  assert.equal(v, 'a');
});

test('pickView: the DM returns to the last viewed tab, else the first', () => {
  assert.equal(pickView({ isDm: true, visibleIds: ['a', 'b'], current: null, lastViewed: 'b' }), 'b');
  assert.equal(pickView({ isDm: true, visibleIds: ['a', 'b'], current: null, lastViewed: 'gone' }), 'a');
  assert.equal(pickView({ isDm: false, visibleIds: [], current: 'a', charRoom: 'a', prevCharRoom: null }), null);
});

test('canMoveHere: players need an unlocked room and a revealed square; the DM always can', () => {
  const revealed = new Set(['1_1']);
  assert.deepEqual(canMoveHere({ isDm: false, unlocked: true, revealed, key: '1_1' }), { ok: true });
  assert.deepEqual(canMoveHere({ isDm: false, unlocked: true, revealed, key: '2_2' }), { ok: false, reason: 'That square is hidden' });
  assert.deepEqual(canMoveHere({ isDm: false, unlocked: false, revealed, key: '1_1' }), { ok: false, reason: 'That room was just locked' });
  assert.deepEqual(canMoveHere({ isDm: true, unlocked: false, revealed, key: '2_2' }), { ok: true });
});

test('canMoveHere: off the map stops everyone (to a player it reads as hidden), a wall in the way stops players only', () => {
  const revealed = new Set(['1_1']);
  assert.deepEqual(canMoveHere({ isDm: true, unlocked: true, revealed, key: '1_1', inMap: false }), { ok: false, reason: 'That spot is off the map' });
  assert.deepEqual(canMoveHere({ isDm: false, unlocked: true, revealed, key: '1_1', inMap: false }), { ok: false, reason: 'That square is hidden' });
  assert.deepEqual(canMoveHere({ isDm: false, unlocked: true, revealed, key: '1_1', pathBlocked: true }), { ok: false, reason: 'A wall is in the way' });
  assert.deepEqual(canMoveHere({ isDm: true, unlocked: true, revealed, key: '1_1', pathBlocked: true }), { ok: true });
  // the cheaper reasons come first
  assert.equal(canMoveHere({ isDm: false, unlocked: true, revealed, key: '2_2', pathBlocked: true }).reason, 'That square is hidden');
});

test('moveUpdate sets the room and that room position in one update', () => {
  assert.deepEqual(moveUpdate('cave', 75, 125), { room: 'cave', dark: null, 'positions/cave': { x: 75, y: 125 } });
});

test('undo stack: newest first, capped, empty pop is null', () => {
  const s = createUndoStack(2);
  assert.equal(s.pop(), null);
  s.push(1); s.push(2); s.push(3);
  assert.equal(s.size, 2);
  assert.equal(s.pop(), 3);
  assert.equal(s.pop(), 2);
  assert.equal(s.pop(), null);
  s.push(4); s.clear();
  assert.equal(s.size, 0);
});

test('undoWrite restores a character room and position, or a monster position', () => {
  assert.deepEqual(undoWrite('c1', { kind: 'char', id: 'seth', before: { room: 'hall', x: 10, y: 20 } }),
    { path: 'campaigns/c1/characters/seth', value: { room: 'hall', dark: null, 'positions/hall': { x: 10, y: 20 } } });
  assert.deepEqual(undoWrite('c1', { kind: 'monster', mapId: 'hall', id: 'gob', before: { x: 5, y: 6 } }),
    { path: 'campaigns/c1/maps/hall/monsters/gob', value: { x: 5, y: 6 } });
});

test('reorderIds moves a tab onto another tab position, either direction', () => {
  assert.deepEqual(reorderIds(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a']);
  assert.deepEqual(reorderIds(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(reorderIds(['a', 'b', 'c'], 'b', 'b'), ['a', 'b', 'c']);
  assert.deepEqual(reorderIds(['a', 'b'], 'x', 'a'), ['a', 'b']);
});

test('orderUpdates and nextOrder', () => {
  assert.deepEqual(orderUpdates(['b', 'a']), { 'rooms/b/order': 0, 'rooms/a/order': 1 });
  assert.equal(nextOrder(roomList(index, null)), 2);
  assert.equal(nextOrder([]), 0);
});

test('indexFromMaps: legacy active map first and unlocked, the rest locked by name', () => {
  const maps = { z: { name: 'Zoo' }, act: { name: 'Tavern' }, b: { name: 'Bridge' } };
  assert.deepEqual(indexFromMaps(maps, 'act'), {
    act: { name: 'Tavern', unlocked: true, order: 0 },
    b: { name: 'Bridge', unlocked: false, order: 1 },
    z: { name: 'Zoo', unlocked: false, order: 2 },
  });
  assert.deepEqual(indexFromMaps(null, 'act'), {});
});

test('clampCrop keeps the rectangle inside the image and refuses tiny crops', () => {
  assert.deepEqual(clampCrop({ x: -20, y: 10.4, w: 300, h: 200 }, 1000, 800), { x: 0, y: 10, w: 280, h: 200 });
  assert.deepEqual(clampCrop({ x: 900, y: 700, w: 300, h: 300 }, 1000, 800), { x: 900, y: 700, w: 100, h: 100 });
  assert.deepEqual(clampCrop({ x: 500, y: 500, w: -200, h: -150 }, 1000, 800), { x: 300, y: 350, w: 200, h: 150 });
  assert.equal(clampCrop({ x: 0, y: 0, w: 99, h: 500 }, 1000, 800), null);
});
