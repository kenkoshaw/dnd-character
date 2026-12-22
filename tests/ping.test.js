import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pingEvent, pingTimeLeft, pingColor, PING_LIFETIME_MS } from '../js/ping.js';

const base = { sid: 's1', mapId: 'm1', x: 120.5, y: 80, color: '#3366ff', name: 'Thorn', uid: 'u1', at: 1000 };

test('pingColor keeps #rrggbb and falls back to green for anything else', () => {
  assert.equal(pingColor('#3366ff'), '#3366ff');
  assert.equal(pingColor('#ABCDEF'), '#ABCDEF');
  for (const bad of [undefined, null, '', 'red', '#fff', '#3366ff;background:url(x)', 7])
    assert.equal(pingColor(bad), '#52c46a');
});

test('pingEvent: the stored shape, with a safe colour and a short name', () => {
  assert.deepEqual(pingEvent(base), {
    kind: 'ping', sid: 's1', mapId: 'm1', x: 120.5, y: 80, color: '#3366ff', name: 'Thorn', by: 'u1', at: 1000,
  });
  assert.equal(pingEvent({ ...base, color: undefined }).color, '#52c46a'); // a character with no ring colour
  assert.equal(pingEvent({ ...base, name: `  ${'x'.repeat(60)}` }).name.length, 40);
  assert.equal(pingEvent({ ...base, name: undefined }).name, '');
});

test('pingTimeLeft: the rest of the lifetime, for the room being looked at', () => {
  const ev = pingEvent(base);
  assert.equal(pingTimeLeft(ev, { now: 1000, viewMapId: 'm1' }), PING_LIFETIME_MS);
  assert.equal(pingTimeLeft(ev, { now: 2200, viewMapId: 'm1' }), PING_LIFETIME_MS - 1200);
  assert.equal(pingTimeLeft(ev, { now: 900, viewMapId: 'm1' }), PING_LIFETIME_MS); // sender's clock a little ahead
  assert.equal(pingTimeLeft(ev, { now: 1000 + PING_LIFETIME_MS, viewMapId: 'm1' }), 0); // over
  assert.equal(pingTimeLeft(ev, { now: 1000, viewMapId: 'm2' }), 0);  // another room
  assert.equal(pingTimeLeft(ev, { now: 1000, viewMapId: null }), 0);  // no room open
});

test('pingTimeLeft: anything malformed, or not a ping, is never shown', () => {
  const at = { now: 1000, viewMapId: 'm1' };
  assert.equal(pingTimeLeft(null, at), 0);
  assert.equal(pingTimeLeft({ ...pingEvent(base), kind: undefined }, at), 0); // an attack effect
  assert.equal(pingTimeLeft({ ...pingEvent(base), x: '120' }, at), 0);
  assert.equal(pingTimeLeft({ ...pingEvent(base), y: NaN }, at), 0);
  assert.equal(pingTimeLeft({ ...pingEvent(base), at: undefined }, at), 0);
  assert.equal(pingTimeLeft({ ...pingEvent(base), by: undefined }, at), 0);
});
