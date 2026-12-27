// Every attack effect there is, in the groups the skill card shows, and which
// one an attack gets when nobody chose. Pure: no DOM, no Firebase.
import { clamp, isColor } from './kit.js';

// One kind of attack → its effects. variants: [number, label, extra?].
// paint: the painter (paintWeapons.js, paintMagic.js, paintSupport.js). cps: squares per second.
const family = (type, common, variants) => variants.map(([v, label, extra]) =>
  ({ id: `${type}-${v}`, label, paint: type, v, kind: 'ranged', tail: 590, ...common, ...extra }));
const melee = (type, common, variants) => family(type, { kind: 'melee', tail: 485, ...common }, variants.map(([v, label, land, extra]) => [v, label, { land, ...extra }]));
const shot = (type, common, variants) => family(type, { tail: 535, start: 45, land: 183, slowest: 950, ...common }, variants);
const spell = (type, common, variants) => family(type, { spell: true, start: 95, land: 240, slowest: 1200, ...common }, variants);

// Plays on the target for `ms`, from the start; flows: between it and the caster.
const support = (type, common, variants) => family(type, { kind: 'support', land: 400, ...common },
  variants.map(([v, label, color, ms, extra]) => [v, label, { color, tail: ms - (extra?.land ?? 400), ...extra }]));

// The first effects (effects.js) stand last in each group. Their colours are
// fixed; color is only for the reduced-motion version. Attacks saved with one keep it.
// cover: the effect whose picture stands for the group.
export const EFFECT_GROUPS = Object.freeze([
  { id: 'melee', label: 'Melee', cover: 'slash-2', effects: [
    ...melee('slash', { sound: 'swish', color: '#b2daff' }, [[1, 'Swift Slash', 117], [2, 'Cross Slash', 142]]),
    ...melee('cleave', { sound: 'swish', color: '#f3b45d' }, [[2, 'Heavy Cleave', 183], [3, 'Cyclone Cleave', 211]]),
    ...melee('pierce', { sound: 'swish', color: '#8ed8ff' }, [[1, 'Quick Thrust', 103], [2, 'Driving Pierce', 142], [3, 'Triple Thrust', 192]]),
    ...melee('smash', { sound: 'punch', color: '#e9a25c', tail: 610 }, [[1, 'Crushing Blow', 152], [2, 'Groundbreaker', 201], [3, 'Meteor Smash', 237]]),
    ...melee('punch', { sound: 'punch', color: '#ffd18b' }, [[1, 'Quick Jab', 95], [3, 'Power Punch', 154]]),
    ...melee('claws', { sound: 'claw', color: '#f58989' }, [[1, 'Raking Claws', 126], [2, 'Savage Rend', 151]]),
    ...melee('bite', { sound: 'claw', color: '#e97863' }, [[2, 'Predator Bite', 175]]),
    { id: 'slash',     label: 'Sword slash',    kind: 'melee',  sound: 'swish',   color: '#f4f8ff' },
    { id: 'punch',     label: 'Punch',          kind: 'melee',  sound: 'punch',   color: '#ffd23f' },
    { id: 'claws',     label: 'Claws',          kind: 'melee',  sound: 'claw',    color: '#ff3b3b' },
  ] },
  { id: 'ranged', label: 'Ranged', cover: 'arrow-1', effects: [
    ...shot('arrow', { sound: 'twang', color: '#d8b17b', cps: 18 }, [[1, 'Swift Arrow'], [2, 'Power Arrow', { cps: 16.38 }], [3, 'Volley Arrow']]),
    ...shot('bolt', { sound: 'thunk', color: '#91cffb', cps: 23 }, [[2, 'Heavy Bolt', { cps: 20.93 }], [3, 'Charged Bolt']]),
    ...shot('dagger', { sound: 'whoosh', color: '#c2ddf2', cps: 14 }, [[2, 'Spinning Dagger', { cps: 12.74 }], [3, 'Twin Daggers']]),
    ...shot('javelin', { sound: 'whoosh', color: '#e4be83', cps: 14 }, [[2, 'Heavy Javelin', { cps: 12.74 }], [3, 'Spiral Javelin']]),
    ...shot('stone', { sound: 'thunk', color: '#bf9878', cps: 11 }, [[1, 'Sling Stone'], [2, 'Heavy Boulder', { cps: 10.01 }], [3, 'Fragmenting Stone']]),
    ...shot('whip', { sound: 'swish', color: '#e8a76f', cps: 22, land: 157 }, [[1, 'Lashing Whip']]),
    ...shot('gust', { sound: 'whoosh', color: '#93e1dd', cps: 13 }, [[1, 'Wind Blade'], [2, 'Twin Gust', { cps: 11.83 }], [3, 'Cyclone Gust']]),
    { id: 'arrow',     label: 'Arrow',          kind: 'ranged', sound: 'twang',   color: '#c9a36b' },
    { id: 'bolt',      label: 'Crossbow bolt',  kind: 'ranged', sound: 'thunk',   color: '#9aa0aa' },
    { id: 'dagger',    label: 'Thrown dagger',  kind: 'ranged', sound: 'whoosh',  color: '#e8edf5' },
  ] },
  { id: 'magic', label: 'Magic', cover: 'fire-1', effects: [
    ...spell('fire', { sound: 'fire', color: '#ff702e', cps: 12 }, [[1, 'Fire Orb'], [2, 'Flaming Comet'], [3, 'Fire Barrage']]),
    ...spell('ice', { sound: 'ice', color: '#74d9ff', cps: 15 }, [[1, 'Frost Shard'], [2, 'Frozen Lance'], [3, 'Glacial Burst']]),
    ...spell('lightning', { sound: 'thunder', color: '#ffe36c', cps: 32, land: 135 }, [[2, 'Chain Lightning'], [3, 'Thunder Strike', { fromSky: true }]]),
    ...spell('water', { sound: 'splash', color: '#389dff', cps: 11 }, [[1, 'Water Orb'], [3, 'Water Vortex']]),
    ...spell('earth', { sound: 'thunk', color: '#c3935d', cps: 10 }, [[1, 'Rock Missile'], [2, 'Earth Spikes'], [3, 'Boulder Crash']]),
    ...spell('poison', { sound: 'splash', color: '#8bdd47', cps: 12 }, [[1, 'Venom Dart'], [3, 'Poison Cloud', { tail: 980 }]]),
    ...spell('arcane', { sound: 'magic', color: '#d78aff', cps: 15 }, [[1, 'Arcane Orb'], [2, 'Arcane Beam'], [3, 'Orbital Missiles']]),
    ...spell('shadow', { sound: 'magic', color: '#9562e7', cps: 10 }, [[1, 'Shadow Orb'], [3, 'Void Collapse', { tail: 820 }]]),
    { id: 'firebolt',  label: 'Fire bolt',      kind: 'ranged', sound: 'fire',    color: '#ff8a1e' },
    { id: 'fireball',  label: 'Fireball',       kind: 'ranged', sound: 'fire',    color: '#ff5a00' },
    { id: 'missile',   label: 'Magic missile',  kind: 'ranged', sound: 'magic',   color: '#6fc3ff' },
    { id: 'lightning', label: 'Lightning',      kind: 'ranged', sound: 'thunder', color: '#a9c4ff' },
    { id: 'ice',       label: 'Ice shard',      kind: 'ranged', sound: 'ice',     color: '#aee8ff' },
    { id: 'acid',      label: 'Acid splash',    kind: 'ranged', sound: 'splash',  color: '#7bd32a' },
    { id: 'eldritch',  label: 'Eldritch blast', kind: 'ranged', sound: 'zap',     color: '#b45cff' },
    { id: 'radiant',   label: 'Radiant beam',   kind: 'ranged', sound: 'magic',   color: '#ffe9a0' },
  ] },
  // Healing too. These don't hurt: see helps in attack.js.
  { id: 'buff', label: 'Buff', cover: 'healing-2', effects: [
    ...support('healing', { sound: 'magic' }, [[1, 'Healing Pulse', '#b1c4ba', 2200], [2, 'Rising Crosses', '#55ef87', 2400], [3, 'Restoration Spiral', '#19f5b0', 2700]]),
    ...support('holy', { sound: 'magic' }, [[1, 'Divine Light', '#ffe177', 2500], [2, 'Sacred Radiance', '#ffca42', 2100], [3, 'Celestial Blessing', '#ffdf85', 2800]]),
    ...support('shield', { sound: 'magic' }, [[2, 'Hexagonal Barrier', '#46deff', 2800], [3, 'Shield Conjuration', '#729aff', 2500]]),
    ...support('attack', { sound: 'fire' }, [[1, 'Power Surge', '#ff493d', 1800], [2, 'Rising Swords', '#ff7547', 2500, { sound: 'swish' }]]),
    ...support('speed', { sound: 'whoosh' }, [[1, 'Quickening', '#36efff', 2000], [3, 'Wind Rush', '#cc1e1e', 2600]]),
  ] },
  { id: 'debuff', label: 'Debuff', cover: 'curse-2', effects: [
    ...support('curse', { sound: 'magic' }, [[1, 'Cursed Sigil', '#bc65ff', 2900], [2, 'Spectral Skull', '#b475ff', 2800], [3, 'Dark Chains', '#a474ed', 2600]]),
    ...support('stun', { sound: 'zap' }, [[1, 'Orbiting Stars', '#ffdb47', 2700], [2, 'Electric Daze', '#0011ff', 2000], [3, 'Impact Stun', '#ffbe39', 1900, { sound: 'punch', land: 120 }]]),
    ...support('drain', { sound: 'magic', flows: true }, [[1, 'Blood Siphon', '#b8e4ff', 2400], [2, 'Soul Extraction', '#f5f5f5', 2900], [3, 'Vampiric Stream', '#e92e65', 2700]]),
  ] },
]);
export const EFFECTS = Object.freeze(EFFECT_GROUPS.flatMap(g => g.effects));

const FALLBACK = 'arcane-1';
const BY_ID = new Map(EFFECTS.map(e => [e.id, e]));

const BUFFS = new Set(EFFECT_GROUPS.find(g => g.id === 'buff').effects);

export const isEffectId = id => BY_ID.has(id);
export const isBuff = id => BUFFS.has(BY_ID.get(id));
// Unknown or missing ids fall back to the default effect.
export const effectById = id => BY_ID.get(id) || BY_ID.get(FALLBACK);

// Can its colour be changed? Only the painted ones are drawn from one colour.
export const canRecolour = id => Boolean(effectById(id).paint);
// The colour to draw it in: the chosen one if it is one and may be used.
export const effectColor = (def, chosen) => (def.paint && isColor(chosen) ? chosen : def.color);

// How long until the blow lands, in ms, over a distance in squares.
export function impactTime(def, cells) {
  return def.cps ? Math.round(clamp(def.start + cells / def.cps * 1000, def.land, def.slowest)) : def.land;
}

// ---- when nobody chose ----

// attack: { name, range, long, help?, save?, dice? }, ranges in feet. One that
// helps gets a buff. Else the name picks first, then: a saving throw against no
// damage -> curse;
// reach 10 ft or less -> slash; a weapon with a long range -> arrow; anything
// else (spells) -> arcane orb.
const HELP_BY_NAME = [
  [/shield|armou?r|barrier|ward|protect|sanctuary/i, 'shield-3'],
  [/haste|speed|expeditious|longstrider|jump|\bfly/i, 'speed-1'],
  [/strength|weapon|enhance|enlarge|rage|smite/i, 'attack-1'],
  [/bless|holy|faith|guidance|\baid\b|heroism|divine|beacon/i, 'holy-3'],
];
const BY_NAME = [
  [/curse|\bhex\b|\bbane\b/i, 'curse-1'],
  [/\bhold\b|paraly|entangle|\bbind/i, 'curse-3'],
  [/\bstun|daze/i, 'stun-1'],
  [/vampir|drain|siphon/i, 'drain-1'],
  [/crossbow/i, 'bolt-2'],
  [/dagger|knife|dart/i, 'dagger-2'],
  [/javelin|handaxe|throw/i, 'javelin-2'],
  [/bite|fang/i, 'bite-2'],
  [/claw|talon|rend/i, 'claws-1'],
  [/whip|tentacle|tail\b/i, 'whip-1'],
  [/unarmed|punch|fist|kick|jab|slam|strike|shove/i, 'punch-1'],
  [/fire ?ball/i, 'fire-2'],
  [/fire(?!arm)|flame|burn|scorch/i, 'fire-1'],
  [/magic missile/i, 'arcane-3'],
  [/eldritch/i, 'arcane-2'],
  [/lightning|shock|thunder/i, 'lightning-2'],
  [/\bice\b|frost|cold/i, 'ice-1'],
  [/acid|poison|venom/i, 'poison-1'],
  [/radiant|sacred|guiding|holy|\bsun/i, 'radiant'],
  [/necrotic|shadow|chill touch|\bdark/i, 'shadow-1'],
  [/\bwind|gust/i, 'gust-1'],
  [/sling\b|boulder|\brock\b|\bstone\b/i, 'stone-1'],
];
// Only within reach: thrown or shot, they follow their range.
const BY_NAME_MELEE = [
  [/axe|greatsword|glaive|halberd/i, 'cleave-2'],
  [/spear|rapier|pike|lance|trident|shortsword/i, 'pierce-1'],
  [/mace|hammer|club|maul|flail|staff|morningstar/i, 'smash-1'],
];

export function defaultEffect(attack) {
  const name = String(attack?.name || ''), range = Number(attack?.range);
  if (attack?.help) return HELP_BY_NAME.find(([re]) => re.test(name))?.[1] || 'healing-1';
  const byName = [...BY_NAME, ...(range <= 10 ? BY_NAME_MELEE : [])].find(([re]) => re.test(name));
  if (byName) return byName[1];
  if (attack?.save && !attack.dice) return 'curse-1';
  if (range <= 10) return 'slash-1';
  if (Number(attack?.long) > range) return 'arrow-1';
  return FALLBACK;
}
