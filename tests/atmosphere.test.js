import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHOICES, cleanAtmosphere, storedAtmosphere, sameAtmosphere, lightColor, SPOTS_MAX } from '../js/atmosphere.js';
import { litOutline, frameShadows, torchSpot, burning } from '../js/light.js';
import { AMBIENCE } from '../js/fx/recordings.js';
import { seamless } from '../js/fx/stretch.js';
import { roomList } from '../js/rooms.js';

const NONE = { light: null, lightAt: 50, weather: null, weatherAt: 50, sound: null, soundAt: 50, music: null, musicAt: 50, torches: false, torchFt: 40, spots: [] };

test('cleanAtmosphere keeps what exists and drops the rest', () => {
  assert.deepEqual(cleanAtmosphere(null), NONE);
  assert.deepEqual(cleanAtmosphere({ light: 'moon', lightAt: 400, weather: 'frogs', weatherAt: 'x', sound: 'dread', music: 'dread', musicAt: 0, torches: 1, torchFt: 2,
    spots: { b: { x: 10.4, y: 2 }, a: { x: 1, y: 1, off: true }, c: { x: 'no', y: 1 } } }),
  { ...NONE, light: 'moon', lightAt: 100, music: 'dread', musicAt: 0, torchFt: 5, spots: [{ id: 'a', x: 1, y: 1, off: true }, { id: 'b', x: 10, y: 2, off: false }] }); // dread is music, not a place
  assert.equal(cleanAtmosphere({ spots: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`s${i}`, { x: i, y: 0 }])) }).spots.length, SPOTS_MAX);
});

test('a room saved before strengths looks as it did', () => {
  assert.deepEqual(cleanAtmosphere({ light: 'moon', weather: 'rain', sound: 'rain' }), { ...NONE, light: 'moon', weather: 'rain', sound: 'rain' });
  const torch = cleanAtmosphere({ light: 'torch' });
  assert.deepEqual([torch.light, torch.torches, torch.torchFt], ['dark', true, 40]);
  lightColor(torch.light, torch.lightAt, false).forEach((v, i) => assert.ok(Math.abs(v - [46, 42, 58][i]) <= 6)); // the colour it had
  const dark = cleanAtmosphere({ light: 'dark' });
  assert.deepEqual([dark.torches, dark.torchFt], [true, 15]);
  assert.equal(cleanAtmosphere({ light: 'dark', lightAt: 50 }).torches, false); // from now on, only if chosen
});

test('storedAtmosphere holds only what was chosen, and reads back the same', () => {
  assert.equal(storedAtmosphere({ ...NONE, lightAt: 80, torchFt: 10 }), null);
  const a = { ...NONE, light: 'dark', lightAt: 0, music: 'dread', musicAt: 70, torchFt: 25, spots: [{ id: 'a', x: 1, y: 2, off: false }, { id: 'b', x: 3, y: 4, off: true }] };
  assert.deepEqual(storedAtmosphere(a), { light: 'dark', lightAt: 0, music: 'dread', musicAt: 70, spots: { a: { x: 1, y: 2 }, b: { x: 3, y: 4, off: true } }, torchFt: 25 });
  assert.deepEqual(cleanAtmosphere(storedAtmosphere(a)), a);
  assert.ok(sameAtmosphere(a, { ...a, spots: [...a.spots].reverse() }));
  assert.ok(sameAtmosphere(NONE, { ...NONE, weatherAt: 9 })); // the strength of nothing
  assert.ok(!sameAtmosphere(a, { ...a, lightAt: 1 }));
});

test('lightColor: none at 0, stronger further up, lighter for the DM', () => {
  assert.equal(lightColor('moon', 0, false), null);
  assert.equal(lightColor(null, 50, false), null);
  assert.deepEqual(lightColor('moon', 50, false), [110, 130, 188]);
  const [half, full, dm] = [lightColor('dark', 25, false), lightColor('dark', 100, false), lightColor('dark', 100, true)];
  assert.ok(half[0] > 56 && full[0] < 56 && dm[0] > full[0]);
});

const grid = { cellPx: 50, offX: 0, offY: 0 };
// Is a point (relative to the light) inside the outline?
const lit = (outline, x, y) => outline.reduce((inside, [ax, ay], i) => {
  const [bx, by] = outline[(i + 1) % outline.length];
  return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !inside : inside;
}, false);

test('litOutline: no wall in reach, no outline', () => {
  assert.equal(litOutline({ x: 25, y: 25 }, 100, new Set(), grid), null);
  assert.equal(litOutline({ x: 25, y: 25 }, 100, new Set(['v_9_0']), grid), null);
});

test('litOutline: a wall throws a shadow, and light goes round its end', () => {
  const o = litOutline({ x: 25, y: 25 }, 200, new Set(['v_1_0']), grid); // x = 50, y 0 to 50: 25 px to the right
  assert.ok(lit(o, 20, 0) && !lit(o, 30, 0) && !lit(o, 150, 100)); // behind it
  assert.ok(lit(o, 30, 45) && lit(o, -150, 0) && lit(o, 0, 150)); // past its end, and the other way
});

test('litOutline: nothing gets out of a closed room, at any spot in it; a door lets a beam through', () => {
  const room = new Set();
  for (let i = 0; i < 3; i++) for (const k of [`h_${i}_0`, `h_${i}_3`, `v_0_${i}`, `v_3_${i}`]) room.add(k);
  for (let x = 6; x < 150; x += 13) for (let y = 6; y < 150; y += 13) {
    for (const [px, py] of litOutline({ x, y }, 400, room, grid))
      assert.ok(px + x > -0.01 && px + x < 150.01 && py + y > -0.01 && py + y < 150.01, `${x},${y} leaks to ${px + x},${py + y}`);
  }
  room.delete('v_3_1');
  const o = litOutline({ x: 75, y: 75 }, 400, room, grid);
  assert.ok(lit(o, 200, 0) && !lit(o, 200, 150) && !lit(o, 0, 100));
});

test('litOutline: walls that cross in the middle of long ones cast one shadow', () => {
  const cross = new Set(['h_1_1', 'h_2_1', 'h_3_1', 'v_2_0', 'v_2_1', 'v_2_2']); // across y = 50 (50 to 200), down x = 100 (0 to 150)
  const o = litOutline({ x: 75, y: 75 }, 100, cross, grid);
  assert.ok(lit(o, 20, -20) && !lit(o, 40, 0) && !lit(o, 0, -40) && !lit(o, 40, -40));
});

test('frameShadows: three uprights and a crossbar behind each window, and none out of reach', () => {
  // The light at (75, 75), a window at x = 150 from y = 50 to 100.
  const quads = frameShadows({ x: 75, y: 75 }, 300, new Set(['v_3_1']), grid);
  assert.equal(quads.length, 4);
  for (const q of quads) {
    assert.ok(q.every(([x]) => x >= 75 - 1e-6)); // behind it
    const area = q.reduce((sum, [x, y], i) => { const [a, b] = q[(i + 1) % 4]; return sum + x * b - y * a; }, 0);
    assert.ok(area < 0); // all the same way round, or where they cross would be a hole
  }
  const cross = quads[3].map(([x]) => x);
  assert.ok(Math.min(...cross) > 80 && Math.max(...cross) < 300 && Math.max(...cross) - Math.min(...cross) < 10);
  assert.equal(frameShadows({ x: 75, y: 75 }, 300, new Set(['v_3_1', 'v_3_2']), grid).length, 8);
  assert.deepEqual(frameShadows({ x: 75, y: 75 }, 60, new Set(['v_3_1']), grid), []);
  assert.deepEqual(frameShadows({ x: 150, y: 20 }, 300, new Set(['v_3_1']), grid), []); // along its line
});

test('burning: a torch is out while its square is under fog, or when it was put out', () => {
  const spots = [{ id: 'open', x: 60, y: 10, off: false }, { id: 'fog', x: 160, y: 10, off: false }, { id: 'off', x: 70, y: 20, off: true }];
  assert.deepEqual(burning(spots, new Set(['1_0']), grid).map(s => s.id), ['open']);
  assert.deepEqual(burning(spots, new Set(['1_0', '3_0']), grid).map(s => s.id), ['open', 'fog']);
});

test('torchSpot keeps off the sides of its square', () => {
  assert.deepEqual(torchSpot({ x: 50, y: 75 }, grid), { x: 56, y: 75 });
  assert.deepEqual(torchSpot({ x: 49.9, y: 98 }, grid), { x: 44, y: 94 });
});

test('every ambience is offered once, in its own list', () => {
  const offered = CHOICES.filter(c => ['sound', 'music'].includes(c.key)).flatMap(c => c.options.map(o => o.id));
  assert.deepEqual(offered.sort(), Object.keys(AMBIENCE).sort());
  for (const a of Object.values(AMBIENCE)) assert.ok(a.volume > 0 && a.blend > 0 && a.label);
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
