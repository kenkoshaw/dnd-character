import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewAreaWatch } from '../js/newArea.js';

const grid = { cellPx: 50, offX: 0, offY: 0 };
const at = (...keys) => new Set(keys);
function setUp() {
  let played = 0, time = 0;
  const watch = createNewAreaWatch({ play: () => { played++; }, now: () => time });
  // → how often it played for what fn did, long after whatever came before
  return { watch, during: fn => { time += 60000; const before = played; fn(); return played - before; }, wait: ms => { time += ms; } };
}

test('squares: a room as it opens is silent, one reveal plays once, hiding and the same again never', () => {
  const { watch, during } = setUp();
  const read = (revealed, more = {}) => during(() => watch.squares({ room: 'hall', grid, revealed, ...more }));
  assert.equal(read(at('1_1')), 0);
  assert.equal(read(at('1_1', '2_1', '3_1')), 1);
  assert.equal(read(at('1_1', '2_1', '3_1')), 0); // something else in the room changed
  assert.equal(read(at('1_1')), 0);
  assert.equal(read(at('4_4')), 1); // some hidden, some shown
});

test('squares: silent in a locked room, on a new grid, and in another room or one opened again', () => {
  const { watch, during } = setUp();
  const read = (revealed, more = {}) => during(() => watch.squares({ room: 'hall', grid, revealed, ...more }));
  read(at('1_1'));
  assert.equal(read(at('1_1', '2_1'), { locked: true }), 0);
  assert.equal(read(at('5_5', '6_6'), { grid: { ...grid, cellPx: 40 } }), 0);
  assert.equal(read(at('7_7'), { room: 'crypt' }), 0);
  watch.leave();
  assert.equal(read(at('7_7', '8_8'), { room: 'crypt' }), 0);
});

test('rooms: one that is unlocked plays, also a new one; not the first look, a rename, or while the player is in the dark', () => {
  const { watch, during } = setUp();
  const read = (index, options) => during(() => watch.rooms(index, options));
  const hall = { unlocked: true }, shut = { unlocked: false };
  assert.equal(read(null), 0);
  assert.equal(read({ hall, crypt: shut }), 0);
  assert.equal(read({ hall: { ...hall, name: 'Great hall' }, crypt: shut }), 0);
  assert.equal(read({ hall, crypt: { unlocked: true } }), 1);
  assert.equal(read({ hall, crypt: shut }), 0);
  assert.equal(read({ hall, crypt: shut, cave: { unlocked: true } }, { quiet: true }), 0);
  assert.equal(read({ hall, crypt: shut, cave: { unlocked: true } }), 0);
});

test('one reveal that opens a room and lights the player up plays once', () => {
  const { watch, during, wait } = setUp();
  watch.rooms({ hall: { unlocked: true } });
  assert.equal(during(() => { watch.outOfTheDark(); watch.rooms({ hall: { unlocked: true }, crypt: { unlocked: true } }); }), 1);
  assert.equal(during(() => { watch.outOfTheDark(); wait(1500); watch.outOfTheDark(); }), 2);
});
