import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TINTS, cleanTints, squareLook, paintTint, unpaintTint, tintUpdates } from '../js/tints.js';

const shadeOf = (id, key) => squareLook(id, key).shade;

test('every tint has an id of its own and proper colours', () => {
  assert.equal(new Set(TINTS.map(t => t.id)).size, TINTS.length);
  for (const t of TINTS) for (const c of t.shades) assert.match(c, /^#[0-9a-f]{6}$/);
});

test('a square always gets the same shade, and a tint uses all of its shades about equally', () => {
  assert.deepEqual(squareLook('blue', '3_4'), squareLook('blue', '3_4'));
  for (const s of squareLook('blue', '3_4').specks) assert.ok(s.x > 0 && s.x + s.w < 1 && s.y > 0 && s.y + s.h < 1, 'specks stay inside the square');
  for (const t of TINTS) {
    const count = Object.fromEntries(t.shades.map(c => [c, 0]));
    for (let c = -1; c < 29; c++) for (let r = -1; r < 29; r++) count[shadeOf(t.id, `${c}_${r}`)]++;
    for (const n of Object.values(count)) assert.ok(n > 120 && n < 240, `${t.id}: ${JSON.stringify(count)}`);
  }
});

test('the shades make no rows or columns: neighbours match no more often than chance', () => {
  for (const t of TINTS) for (const [dc, dr] of [[1, 0], [0, 1], [1, 1]]) {
    let same = 0;
    for (let c = 0; c < 40; c++) for (let r = 0; r < 40; r++) same += shadeOf(t.id, `${c}_${r}`) === shadeOf(t.id, `${c + dc}_${r + dr}`);
    assert.ok(same / 1600 > 0.14 && same / 1600 < 0.26, `${t.id} ${dc},${dr}: ${same / 1600}`);
  }
});

test('painting, painting over, rubbing out and taking it back', () => {
  const tints = { '0_0': 'blue', '1_0': 'green' };
  const over = paintTint(['0_0', '1_0', '2_0'], 'green', tints);
  assert.deepEqual(over, [['0_0', 'blue'], ['2_0', null]]);
  assert.deepEqual(tints, { '0_0': 'green', '1_0': 'green', '2_0': 'green' });
  const rubbed = paintTint(['1_0', '9_9'], null, tints);
  assert.deepEqual(rubbed, [['1_0', 'green']]);
  unpaintTint(rubbed, tints);
  unpaintTint(over, tints);
  assert.deepEqual(tints, { '0_0': 'blue', '1_0': 'green' });
});

test('only what differs is written', () => {
  assert.deepEqual(tintUpdates({ a: 'blue', b: 'red', c: 'grey' }, { a: 'blue', b: 'green', d: 'dark' }), { b: 'green', c: null, d: 'dark' });
  assert.deepEqual(tintUpdates({ a: 'blue' }, { a: 'blue' }), {});
});

test('stored tints that do not exist are left out', () => {
  assert.deepEqual(cleanTints({ '0_0': 'blue', '1_0': 'nope', '2_0': 7, '3_0': 'toString' }), { '0_0': 'blue' });
  assert.deepEqual(cleanTints(null), {});
});
