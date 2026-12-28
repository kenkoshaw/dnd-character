import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHealth, nextNote, reminder } from '../js/healthReminder.js';

const thorn = (cur, { temp = 0, at = 1, ...rest } = {}) => ({ name: 'Thorn', ddb: { id: '7', syncedAt: at, hp: { cur, max: 38, temp }, ...rest } });
const fight = (ch, id = 'b1') => ({ id, phase: 'turns', health: startHealth({ t: ch }) });
// Runs through [battle, character] pairs, as the browser sees them.
const run = (...steps) => steps.reduce((note, [battle, ch]) => nextNote(note, battle, 't', ch), null);
const show = (note, ch, battle = null) => reminder(note, battle, ch);

test('the health kept as the turns begin: characters with a sheet only', () => {
  assert.deepEqual(startHealth({ t: thorn(30, { temp: 5 }), u: { name: 'No sheet' } }), { t: { cur: 30, temp: 5, at: 1 } });
  assert.equal(startHealth({ u: {} }), null);
  assert.equal(startHealth({ t: thorn(38, { overrides: { hpMax: 20 } }) }).t.cur, 20); // as the board shows it
});

test('health that changed is shown when the battle is over, not before', () => {
  const b = fight(thorn(30));
  const during = run([b, thorn(30)], [b, thorn(23)]);
  assert.equal(show(during, thorn(23), b), null);
  assert.deepEqual(show(nextNote(during, null, 't', thorn(23)), thorn(23)), { cur: 23, max: 38, temp: null, undone: null });
});

test('nothing for health that did not change, a battle that never began, or one from before this existed', () => {
  const b = fight(thorn(30));
  assert.equal(run([b, thorn(30)], [b, thorn(20)], [b, thorn(30)], [null, thorn(30)]), null);
  assert.equal(run([{ id: 'b1', phase: 'initiative' }, thorn(30)], [null, thorn(20)]), null);
  assert.equal(run([{ id: 'b1', phase: 'turns' }, thorn(30)], [null, thorn(20)]), null);
});

test('temporary points are named when there were or are any', () => {
  const b = fight(thorn(30, { temp: 5 }));
  assert.equal(show(run([b, thorn(30, { temp: 5 })], [null, thorn(28)]), thorn(28)).temp, 0);
});

test('damage that lands after the end, or a correction, changes the number', () => {
  const b = fight(thorn(30));
  const note = run([b, thorn(23)], [null, thorn(23)], [null, thorn(15)]);
  assert.equal(show(note, thorn(15)).cur, 15);
});

test('a resync: done when the sheet has the number, otherwise the number stands', () => {
  const b = fight(thorn(30));
  const ended = run([b, thorn(23)], [null, thorn(23)]);
  assert.equal(nextNote(ended, null, 't', thorn(23, { at: 2 })), null);
  const undone = nextNote(ended, null, 't', thorn(30, { at: 2 }));
  assert.deepEqual(show(undone, thorn(30, { at: 2 })), { cur: 23, max: 38, temp: null, undone: 30 });
  assert.equal(nextNote(undone, null, 't', thorn(23, { at: 3 })), null);
});

test('a resync in the battle: shown, even if the health ends where it began', () => {
  const b = fight(thorn(30));
  assert.equal(show(run([b, thorn(30)], [b, thorn(20, { at: 2 })], [null, thorn(30, { at: 2 })]), thorn(30, { at: 2 })).cur, 30);
});

test('the next battle: hides the card, which comes back afterwards with the latest number', () => {
  const b1 = fight(thorn(30)), b2 = fight(thorn(23), 'b2');
  // away as the first one ended: its end is noticed when the second is on
  const note = run([b1, thorn(23)], [b2, thorn(23)]);
  assert.equal(show(note, thorn(23), b2), null);
  assert.equal(show(nextNote(note, null, 't', thorn(23)), thorn(23)).cur, 23); // unhurt in the second
  assert.equal(show(nextNote(note, null, 't', thorn(9)), thorn(9)).cur, 9);
});

test('a character that is not loaded or not linked leaves the note alone', () => {
  const b = fight(thorn(30));
  const note = run([b, thorn(23)]);
  assert.equal(nextNote(note, null, 't', undefined), note);
  assert.equal(nextNote(note, null, 't', { name: 'Thorn' }), note);
  assert.equal(show(run([b, thorn(23)], [null, thorn(23)]), { name: 'Thorn' }), null);
});
