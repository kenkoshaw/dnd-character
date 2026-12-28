// The sounds that are recordings; the loops a room can have are at the end. A sound's name is its file: 'melee/sword' is
// sounds/melee/sword.mp3. The folders are the effect groups of catalogue.js, and
// `board` for what is no effect. Pure: a list, nothing is loaded here.
//
// To add one: put the MP3 in its group's folder, add a line here, and name it in
// catalogue.js. For another version of a sound, number the files (punch-1.mp3,
// punch-2.mp3) and give each its volume; one of them plays at random each time.
//
// volumes: how loud each version plays. standIn: the sound made in sounds.js that
// plays until the file has loaded, or if it can't. fits: what it is made to last as
// long as, if anything: the 'flight' of a shot, or the whole 'effect', which goes on
// after it lands. A 'move' is cut to length instead, so that steps keep their pace.
const sound = (standIn, volumes, fits = null) => ({ standIn, volumes, fits });

export const RECORDED = Object.freeze({
  'melee/sword': sound('swish', [1]),
  'melee/heavy-swing': sound('swish', [1]),
  'melee/stab': sound('swish', [0.6]),
  'melee/punch': sound('punch', [0.5, 0.5]),
  'melee/claw': sound('claw', [0.8, 1.8]),

  'ranged/arrow': sound('twang', [1], 'flight'),
  'ranged/crossbow': sound('thunk', [1], 'flight'),
  'ranged/dagger': sound('whoosh', [1], 'flight'),
  'ranged/heavy-throw': sound('whoosh', [1.3], 'flight'),
  'ranged/whip': sound('swish', [0.8], 'flight'),
  'ranged/wind': sound('whoosh', [1], 'flight'),

  'magic/fireball': sound('fire', [1.2], 'effect'),
  'magic/fireball-rolling': sound('fire', [1.1], 'effect'),
  'magic/fire-hit': sound('fire', [0.7]),
  'magic/ice-shot': sound('ice', [0.5]),
  'magic/ice-hit': sound('ice', [0.6]),
  'magic/lightning': sound('thunder', [1, 1], 'effect'),
  'magic/water': sound('splash', [1.2], 'effect'),
  'magic/water-hit': sound('splash', [1.2]),
  'magic/earth': sound('thunk', [0.7]),
  'magic/poison': sound('splash', [1.4], 'effect'),
  'magic/arcane': sound('magic', [0.7], 'effect'),
  'magic/shadow': sound('magic', [1], 'effect'),

  'buff/buff': sound('magic', [0.7]),

  'debuff/curse': sound('magic', [1.3], 'effect'),
  'debuff/stun': sound('zap', [1]),
  'debuff/drain': sound('magic', [1]),

  'board/hit': sound('thud', [0.6, 0.6, 0.6]),
  'board/wall-metal': sound('thunk', [3]),
  'board/wall-blunt': sound('thunk', [0.8]),
  'board/death-small': sound('death', [1.2]),
  'board/death-large': sound('death', [0.8]),
  'board/ping': sound('ping', [0.9]),
  'board/running': sound('thunk', [0.6], 'move'),
  'board/new-area': sound('magic', [5]),
  'board/treasure': sound('magic', [6]),
});

// A sound's versions, as [{ file, volume }]: file without the folder sounds/ and .mp3.
export const versionsOf = id => RECORDED[id].volumes.map((volume, i, all) => ({ file: all.length > 1 ? `${id}-${i + 1}` : id, volume }));
export const RECORDING_FILES = Object.freeze(Object.keys(RECORDED).flatMap(id => versionsOf(id).map(v => v.file)));

// The loops for a room's atmosphere. slot: 'sound' (a place) or 'music'; a room can have one of each.
// To swap one for your own: replace its MP3 in sounds/ambience/ under the same name. To add one: put
// the MP3 there and add a line. Any length up to a few minutes (it is held in memory while it plays).
// blend: seconds its end melts into its start. Long hides the join in rain or wind; a rhythm
// needs it short, in a file that is cut to loop. These were made for this board from
// plain noise and tones, so they carry nobody else's licence; keep it that way in this public repo.
const loop = (slot, icon, label, volume = 1, blend = slot === 'music' ? 0.05 : 2) => ({ slot, icon, label, volume, blend });

export const AMBIENCE = Object.freeze({
  rain: loop('sound', '🌧', 'Rain', 0.8),
  wind: loop('sound', '🍃', 'Wind'),
  cave: loop('sound', '💧', 'Cave'),
  fire: loop('sound', '🔥', 'Campfire'),
  night: loop('sound', '🦗', 'Night'),
  dread: loop('music', '💀', 'Dread'),
  wonder: loop('music', '✨', 'Wonder'),
  battle: loop('music', '🥁', 'Battle drums'),
});
