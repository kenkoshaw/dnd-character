// Every attack effect there is, in the groups the skill card shows, and which
// one an attack gets when nobody chose. Pure: no DOM, no Firebase.
import { clamp, isColor } from './kit.js';

// One kind of attack → its effects. variants: [number, label, extra?].
// paint: the painter (paintMagic.js, paintSupport.js). cps: squares per second.
const family = (type, common, variants) => variants.map(([v, label, extra]) =>
  ({ id: `${type}-${v}`, label, paint: type, v, kind: 'ranged', tail: 590, ...common, ...extra }));
// svg: drawn by melee.js or ranged.js, not painted; they know when the blow lands.
// still: how far on its picture is, 1 as it lands.
const drawn = kind => (type, common, variants) => variants.map(([v, label]) => ({ id: `${type}-${v}`, label, kind, svg: true, ...common }));
const melee = drawn('melee'), ranged = drawn('ranged');
const spell = (type, common, variants) => family(type, { spell: true, start: 95, land: 240, slowest: 1200, ...common }, variants);

// Plays on the target for `ms`, from the start; flows: between it and the caster.
const support = (type, common, variants) => family(type, { kind: 'support', land: 400, ...common },
  variants.map(([v, label, color, ms, extra]) => [v, label, { color, tail: ms - (extra?.land ?? 400), ...extra }]));

// The first effects (effects.js) stand last in each group. Their colours are
// fixed; color is only for the reduced-motion version. Attacks saved with one keep it.
// cover: the effect whose picture stands for the group.
export const EFFECT_GROUPS = Object.freeze([
  { id: 'melee', label: 'Melee', cover: 'slash-2', effects: [
    ...melee('slash', { sound: 'swish', color: '#f4f8ff' }, [[1, 'Silver Flick'], [2, 'Moonblade']]),
    ...melee('cleave', { sound: 'swish', color: '#ffb27a' }, [[2, 'Executioner'], [3, 'Reaper’s Hook']]),
    ...melee('pierce', { sound: 'swish', color: '#dfe8f5' }, [[1, 'Needlepoint'], [2, 'Lancebreaker'], [3, 'Thread the Eye']]),
    ...melee('smash', { sound: 'punch', color: '#ffc46b' }, [[1, 'Hammerfall'], [2, 'Faultline'], [3, 'Bellringer']]),
    ...melee('punch', { sound: 'punch', color: '#ffd23f' }, [[1, 'Straight Jab'], [3, 'Knuckle Stamp']]),
    ...melee('claws', { sound: 'claw', color: '#ff3b3b' }, [[1, 'Red Rake'], [2, 'Predator’s Wake']]),
    ...melee('bite', { sound: 'claw', color: '#ff5a4d' }, [[2, 'Direwolf Clamp']]),
    { id: 'slash',     label: 'Sword slash',    kind: 'melee',  sound: 'swish',   color: '#f4f8ff' },
    { id: 'punch',     label: 'Punch',          kind: 'melee',  sound: 'punch',   color: '#ffd23f' },
    { id: 'claws',     label: 'Claws',          kind: 'melee',  sound: 'claw',    color: '#ff3b3b' },
  ] },
  { id: 'ranged', label: 'Ranged', cover: 'arrow-1', effects: [
    ...ranged('arrow', { sound: 'twang', color: '#c9a36b' }, [[1, 'Trueflight'], [2, 'Hawk’s Descent'], [3, 'Serpent Fletch']]),
    ...ranged('bolt', { sound: 'thunk', color: '#9aa0aa' }, [[2, 'Siegebreaker'], [3, 'Barbed Lock']]),
    ...ranged('dagger', { sound: 'whoosh', color: '#e8edf5' }, [[2, 'Blade Carousel'], [3, 'Last-Turn Trick']]),
    ...ranged('javelin', { sound: 'whoosh', color: '#d8b98a' }, [[2, 'Skyspike'], [3, 'Tomahawk']]),
    ...ranged('stone', { sound: 'thunk', color: '#b8a78f' }, [[1, 'Slingstone'], [2, 'Giant’s Pitch'], [3, 'Skipping Shot']]),
    ...ranged('whip', { sound: 'swish', color: '#c98a5a', still: 1.1 }, [[1, 'Cracklash']]),
    ...ranged('gust', { sound: 'whoosh', color: '#cfe9ff' }, [[1, 'Palm Wind'], [2, 'Gale Wall'], [3, 'Rolling Vortex']]),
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

// Can its colour be changed? The first effects are not drawn from one colour.
const fromOneColour = def => Boolean(def.paint || def.svg);
export const canRecolour = id => fromOneColour(effectById(id));
// The colour to draw it in: the chosen one if it is one and may be used.
export const effectColor = (def, chosen) => (fromOneColour(def) && isColor(chosen) ? chosen : def.color);

// How long until the blow of a painted effect lands, in ms, over a distance in squares.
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
  [/handaxe/i, 'javelin-3'],
  [/javelin|throw/i, 'javelin-2'],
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
  [/boulder|\brock\b/i, 'stone-2'],
  [/sling\b|\bstone\b/i, 'stone-1'],
];
// Only within reach: thrown or shot, they follow their range. The effect shows the weapon.
const BY_NAME_MELEE = [
  [/greatsword/i, 'cleave-2'],
  [/axe|glaive|halberd/i, 'cleave-3'],
  [/rapier|shortsword/i, 'pierce-1'],
  [/spear|pike|lance|trident/i, 'pierce-2'],
  [/hammer|club|maul|staff/i, 'smash-1'],
  [/mace|flail|morningstar/i, 'smash-3'],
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
