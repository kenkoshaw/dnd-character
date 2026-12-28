import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fetchAll, importsOf, oldest, stampOf } from '../js/version.js';

test('stampOf reads a Last-Modified header, and nothing from a missing one', () => {
  assert.equal(stampOf('Mon, 28 Dec 2026 10:52:42 GMT'), Date.UTC(2026, 11, 28, 10, 52, 42));
  assert.equal(stampOf(null), null);
  assert.equal(stampOf('soon'), null);
});

test('oldest picks the file published first', () => {
  assert.deepEqual(oldest(new Map([['a', 3], ['b', 1], ['c', 2]])), { url: 'b', stamp: 1 });
  assert.equal(oldest(new Map()), null);
});

test('importsOf finds static, bare and dynamic imports of the site only', () => {
  const source = `import { a,
    b } from './a.js';
  import './side.js'; export { c } from "../c.js";
  import x from 'https://www.gstatic.com/x.js';
  const m = await import('./late.js'); import { a2 } from './a.js';`;
  assert.deepEqual(importsOf(source, 'https://h/js/ui/z.js').sort(),
    ['https://h/js/c.js', 'https://h/js/ui/a.js', 'https://h/js/ui/late.js', 'https://h/js/ui/side.js']);
});

test('fetchAll goes round a loop once and keeps what failed as null', async () => {
  const files = { 'https://h/a.js': "import './b.js'; import './gone.js'", 'https://h/b.js': "import './a.js'" };
  const asked = [];
  const got = await fetchAll(['https://h/a.js'], async url => { asked.push(url); return files[url] ?? null; });
  assert.equal(asked.length, 3);
  assert.equal(got.get('https://h/gone.js'), null);
  assert.equal(got.get('https://h/b.js'), files['https://h/b.js']);
});

test('from main.js, every module of the site is reached', async () => {
  const root = new URL('../', import.meta.url);
  const got = await fetchAll([new URL('js/main.js', root).href], async url => readFileSync(new URL(url), 'utf8'));
  const all = readdirSync(new URL('js', root), { recursive: true }).filter(f => f.endsWith('.js'))
    .map(f => new URL(`js/${f}`, root).href);
  assert.deepEqual([...got.keys()].sort(), all.sort());
});
