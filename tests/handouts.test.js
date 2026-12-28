import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanHandout, handoutList, isUp, kindOf, TITLE_CARD_MS, TITLE_MAX, TEXT_MAX } from '../js/handouts.js';

test('a handout is trimmed and cut to length; an unknown kind is a letter', () => {
  const { handout } = cleanHandout({ kind: 'x', title: `  ${'a'.repeat(200)}`, text: ` Dear\n\nfriend ${'b'.repeat(5000)}` });
  assert.equal(handout.kind, 'letter');
  assert.equal(handout.title.length, TITLE_MAX);
  assert.equal(handout.text.length, TEXT_MAX);
  assert.ok(handout.text.startsWith('Dear\n\nfriend'));
  assert.equal(kindOf('title').id, 'title');
});

test('what each kind needs', () => {
  const error = h => cleanHandout(h).error;
  assert.match(error({ kind: 'title', title: '  ' }), /title/);
  assert.equal(error({ kind: 'title', title: 'Chapter 1' }), undefined);
  assert.match(error({ kind: 'picture', title: 'Villain' }), /picture/);
  assert.equal(error({ kind: 'picture', title: 'Villain', hasPicture: true }), undefined);
  assert.match(error({ kind: 'letter', title: 'Note' }), /text or a picture/);
  assert.equal(error({ kind: 'letter', title: 'Note', hasPicture: true }), undefined);
});

test('the list is newest first and may be empty', () => {
  assert.deepEqual(handoutList({ a: { at: 1 }, b: { at: 3 }, c: { at: 2 } }).map(h => h.id), ['b', 'c', 'a']);
  assert.deepEqual(handoutList(null), []);
});

test('a letter stays up; a title card is only for those there when it plays', () => {
  const shown = { id: 'a', at: 1000 };
  assert.equal(isUp(shown, { kind: 'letter' }, 1e9), true);
  assert.equal(isUp(shown, { kind: 'title' }, 1000 + TITLE_CARD_MS - 1), true);
  assert.equal(isUp(shown, { kind: 'title' }, 1000 + TITLE_CARD_MS), false);
  assert.equal(isUp(shown, null, 1000), false); // deleted
  assert.equal(isUp(null, { kind: 'letter' }, 1000), false);
});
