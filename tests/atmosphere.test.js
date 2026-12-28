import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHOICES, cleanAtmosphere, sameAtmosphere, glowFeet } from '../js/atmosphere.js';
import { AMBIENCE } from '../js/fx/recordings.js';
import { seamless } from '../js/fx/stretch.js';
import { roomList } from '../js/rooms.js';

const NONE = { light: null, weather: null, sound: null, music: null };

test('cleanAtmosphere keeps what exists and drops the rest', () => {
  assert.deepEqual(cleanAtmosphere(null), NONE);
  assert.deepEqual(cleanAtmosphere({ light: 'torch', weather: 'frogs', sound: 'dread', music: 'dread', x: 1 }),
    { ...NONE, light: 'torch', music: 'dread' }); // dread is music, not a place
});

test('sameAtmosphere: a missing choice is no choice', () => {
  assert.ok(sameAtmosphere(null, NONE));
  assert.ok(sameAtmosphere({ light: 'moon' }, { ...NONE, light: 'moon' }));
  assert.ok(!sameAtmosphere({ light: 'moon' }, { light: 'dusk' }));
});

test('every ambience is offered once, in its own list; only torches and darkness carry a light', () => {
  const offered = CHOICES.filter(c => ['sound', 'music'].includes(c.key)).flatMap(c => c.options.map(o => o.id));
  assert.deepEqual(offered.sort(), Object.keys(AMBIENCE).sort());
  for (const a of Object.values(AMBIENCE)) assert.ok(a.volume > 0 && a.blend > 0 && a.label);
  assert.deepEqual(CHOICES[0].options.filter(o => glowFeet(o.id)).map(o => o.id), ['torch', 'dark']);
  assert.equal(glowFeet(null), 0);
});

test('roomList passes a room\'s atmosphere on, and adds nothing to a room without one', () => {
  const [a, b] = roomList({ a: { name: 'A', order: 0, atmosphere: { light: 'moon' } }, b: { name: 'B', order: 1 } }, null);
  assert.deepEqual(a.atmosphere, { light: 'moon' });
  assert.ok(!('atmosphere' in b));
});

test('seamless: the loop\'s end runs on into its start', () => {
  const ramp = Float32Array.from({ length: 100 }, (_, i) => i);
  const [out] = seamless([ramp], 20);
  assert.equal(out.length, 80);
  assert.equal(out[0], 80); // what followed the last sample, 79
  assert.equal(out[79], 79);
  assert.deepEqual([...out.slice(20)], [...ramp.slice(20, 80)]);
  assert.equal(seamless([ramp], 1000)[0].length, 75); // never more than a quarter
  assert.deepEqual([...seamless([ramp], 0)[0]], [...ramp]);
});
