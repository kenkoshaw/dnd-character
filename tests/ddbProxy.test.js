import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/ddb-proxy/worker.js';

const realFetch = globalThis.fetch;
let upstreamCalls;
beforeEach(() => {
  upstreamCalls = [];
  globalThis.fetch = async url => {
    upstreamCalls.push(url);
    return new Response('{"success":true}', { status: url.endsWith('/403') ? 403 : 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const call = (path, origin, method = 'GET') =>
  worker.fetch(new Request(`https://ddb-proxy.example.workers.dev${path}`, { method, headers: origin ? { Origin: origin } : {} }));

test('passes a character lookup through with CORS for our site', async () => {
  const res = await call('/character/103738151', 'https://kenkoshaw.github.io');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://kenkoshaw.github.io');
  assert.equal(await res.text(), '{"success":true}');
  assert.deepEqual(upstreamCalls, ['https://character-service.dndbeyond.com/character/v5/character/103738151']);
});

test('other origins get the data but no CORS header, so their browsers block it', async () => {
  const res = await call('/character/103738151', 'https://evil.example');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('upstream status passes through (private character)', async () => {
  const res = await call('/character/403', 'http://localhost:8080');
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8080');
});

test('anything but GET /character/<digits> is 404 and never hits D&D Beyond', async () => {
  for (const [path, method] of [['/character/abc', 'GET'], ['/other/1', 'GET'], ['/character/1', 'POST'], ['/', 'GET']]) {
    const res = await call(path, 'https://kenkoshaw.github.io', method);
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  assert.deepEqual(upstreamCalls, []);
});
