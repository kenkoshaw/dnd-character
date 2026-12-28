// The mood of a room: its light, its weather, and what is heard there. Pure logic.
// Only a look and a sound: it hides nothing (fog does that) and changes no rule.
// Where torchlight reaches is worked out in light.js.
//
// campaigns/<cid>/rooms/<mapId>/atmosphere, with only what was chosen (storedAtmosphere):
//   { light, lightAt, weather, weatherAt, sound, soundAt, music, musicAt   an id from the lists below, and its strength
//     torches: true   each character carries one
//     spots: {<id>: {x, y, off?: true}}   torches the DM put on the map, in map px; off: put out
//     torchFt }   how far torchlight spreads
import { AMBIENCE } from './fx/recordings.js';

export const MAP_LIGHTS = [
  { id: 'dusk', label: 'Dawn or dusk', icon: '🌇' },
  { id: 'moon', label: 'Moonlight', icon: '🌙' },
  { id: 'dark', label: 'Darkness', icon: '⚫' },
];
export const WEATHERS = [
  { id: 'rain', label: 'Rain', icon: '🌧' },
  { id: 'snow', label: 'Snow', icon: '❄' },
  { id: 'mist', label: 'Mist', icon: '🌫' },
];
const heardAs = slot => Object.entries(AMBIENCE).filter(([, a]) => a.slot === slot).map(([id, a]) => ({ id, label: a.label, icon: a.icon }));

// What the DM picks one of. none: the choice for nothing; bar: what its strength, 0 to 100, is called.
export const CHOICES = [
  { key: 'light', label: 'Map light', none: 'As drawn', options: MAP_LIGHTS, bar: 'Strength' },
  { key: 'weather', label: 'Weather', none: 'Clear', options: WEATHERS, bar: 'Strength' },
  { key: 'sound', label: 'Ambience', none: 'Quiet', options: heardAs('sound'), bar: 'Loudness' },
  { key: 'music', label: 'Music', none: 'None', options: heardAs('music'), bar: 'Loudness' },
];
export const NORMAL = 50; // the strength everything was made for; 100 is twice that
export const TORCH_FT = { min: 5, max: 80, normal: 40 };
export const SPOTS_MAX = 30;

const byId = (p, q) => (p.id < q.id ? -1 : 1);
const within = (v, lo, hi, other) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : other);

// Before map light and torchlight were apart, 'torch' and 'dark' were lights that
// came with a glow round each character. A light without a strength is from then.
function fromBefore(raw) {
  if (!raw?.light || raw.lightAt !== undefined) return raw;
  if (raw.light === 'torch') return { ...raw, light: 'dark', lightAt: 58, torches: true, torchFt: 40 };
  if (raw.light === 'dark') return { ...raw, torches: true, torchFt: 15 };
  return raw;
}

// What is stored → everything there is to know, safe to draw:
// {light, lightAt, weather, weatherAt, sound, soundAt, music, musicAt, torches, torchFt, spots: [{id, x, y, off}]}
export function cleanAtmosphere(stored) {
  const raw = fromBefore(stored), a = {};
  for (const { key, options } of CHOICES) {
    a[key] = options.some(o => o.id === raw?.[key]) ? raw[key] : null;
    a[`${key}At`] = within(raw?.[`${key}At`], 0, 100, NORMAL);
  }
  a.torches = raw?.torches === true;
  a.torchFt = within(raw?.torchFt, TORCH_FT.min, TORCH_FT.max, TORCH_FT.normal);
  a.spots = Object.entries(raw?.spots || {})
    .filter(([, s]) => Number.isFinite(s?.x) && Number.isFinite(s?.y))
    .map(([id, s]) => ({ id, x: Math.round(s.x), y: Math.round(s.y), off: s.off === true }))
    .sort(byId).slice(0, SPOTS_MAX);
  return a;
}

// The other way round: what to store, or null when nothing is chosen.
export function storedAtmosphere(a) {
  const out = {};
  for (const { key } of CHOICES) if (a[key]) { out[key] = a[key]; out[`${key}At`] = a[`${key}At`]; }
  if (a.torches) out.torches = true;
  if (a.spots.length) out.spots = Object.fromEntries([...a.spots].sort(byId).map(({ id, x, y, off }) => [id, { x, y, ...(off && { off }) }]));
  if (out.torches || out.spots) out.torchFt = a.torchFt;
  return Object.keys(out).length ? out : null;
}

// a, b: from cleanAtmosphere
export const sameAtmosphere = (a, b) => JSON.stringify(storedAtmosphere(a)) === JSON.stringify(storedAtmosphere(b));

// The colours the map is multiplied with at normal strength. The DM's own screen
// stays lighter, to work by.
const COLORS = {
  dusk: { all: [217, 161, 131] },
  moon: { all: [110, 130, 188], dm: [135, 151, 198] },
  dark: { all: [56, 58, 74], dm: [85, 87, 107] },
};
// → [r, g, b], or null when the map keeps its own colours. Twice the strength is the colour twice over.
export function lightColor(light, at, isDm) {
  const c = COLORS[light];
  if (!c || !(at > 0)) return null;
  return ((isDm && c.dm) || c.all).map(v => Math.round(255 * (v / 255) ** (at / NORMAL)));
}
