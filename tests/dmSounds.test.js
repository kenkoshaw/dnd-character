import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DM_SOUNDS, DM_SOUND_LIFETIME_MS, soundEvent, soundToPlay } from '../js/dmSounds.js';
import { RECORDED } from '../js/fx/recordings.js';

test('every sound the DM can play is a recording, under its own id and label', () => {
  for (const s of DM_SOUNDS) assert.ok(RECORDED[s.sound], s.id);
  for (const field of ['id', 'label', 'sound']) assert.equal(new Set(DM_SOUNDS.map(s => s[field])).size, DM_SOUNDS.length);
});

test("soundToPlay: the DM's press, while it is fresh, and nobody else's", () => {
  const ev = soundEvent({ sid: 's', id: 'treasure', uid: 'dm', at: 1000 });
  assert.deepEqual(ev, { kind: 'sound', sid: 's', sound: 'treasure', by: 'dm', at: 1000 });
  const play = (changes, now = 1200, owner = 'dm') => soundToPlay({ ...ev, ...changes }, { now, owner });
  assert.equal(play({}), 'board/treasure');
  assert.equal(play({}, 1000 + DM_SOUND_LIFETIME_MS + 1), null);
  assert.equal(play({ by: 'pat' }), null);
  assert.equal(play({ by: 'pat' }, 1200, null), 'board/treasure'); // a campaign without an owner
  for (const bad of [{ sound: 'nope' }, { sound: 'constructor' }, { kind: 'ping' }, { at: 'x' }]) assert.equal(play(bad), null);
  assert.equal(soundToPlay(null, { now: 1, owner: 'dm' }), null);
});
