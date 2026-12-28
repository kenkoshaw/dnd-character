// The mood of a room: its light, its weather, and what is heard there. Pure logic.
// Only a look and a sound: it hides nothing (fog does that) and changes no rule.
//
// campaigns/<cid>/rooms/<mapId>/atmosphere  {light?, weather?, sound?, music?}: ids from the lists below
import { AMBIENCE } from './fx/recordings.js';

export const LIGHTS = [
  { id: 'dusk', label: 'Dusk', icon: '🌇' },
  { id: 'moon', label: 'Moonlight', icon: '🌙' },
  // glow: how far each character lights the map round them, in feet (a torch: 20 bright, 20 dim)
  { id: 'torch', label: 'Torchlight', icon: '🔥', glow: 40 },
  { id: 'dark', label: 'Darkness', icon: '⚫', glow: 15 },
];
export const WEATHERS = [
  { id: 'rain', label: 'Rain', icon: '🌧' },
  { id: 'snow', label: 'Snow', icon: '❄' },
  { id: 'mist', label: 'Mist', icon: '🌫' },
];
const heardAs = slot => Object.entries(AMBIENCE).filter(([, a]) => a.slot === slot).map(([id, a]) => ({ id, label: a.label, icon: a.icon }));

// What the DM chooses, in the order the panel shows it. none: the choice for nothing.
export const CHOICES = [
  { key: 'light', label: 'Light', none: 'As drawn', options: LIGHTS },
  { key: 'weather', label: 'Weather', none: 'Clear', options: WEATHERS },
  { key: 'sound', label: 'Ambience', none: 'Quiet', options: heardAs('sound') },
  { key: 'music', label: 'Music', none: 'None', options: heardAs('music') },
];

// What is stored → {light, weather, sound, music}, each an id that exists or null.
export const cleanAtmosphere = raw => Object.fromEntries(CHOICES.map(({ key, options }) =>
  [key, options.some(o => o.id === raw?.[key]) ? raw[key] : null]));

export const sameAtmosphere = (a, b) => CHOICES.every(({ key }) => (a?.[key] ?? null) === (b?.[key] ?? null));

export const glowFeet = light => LIGHTS.find(l => l.id === light)?.glow ?? 0;
