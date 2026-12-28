// The loops that play for as long as a room is on screen: one place and one
// piece of music (AMBIENCE in recordings.js). A change fades over from the old
// one to the new. How loud they are is the DM's choice for the room, times each
// person's own.
import { audio, isMuted, onMuteChange } from './sounds.js';
import { AMBIENCE } from './recordings.js';
import { heard, seamless } from './stretch.js';

const KEY = 'vtt_ambience'; // localStorage, 0 to 100: _sound and _music; without either, from when the two were one
const FADE_S = 2.5;
const GAIN_MAX = 2.5; // above this a loop would crackle

const memVolume = {}; // fallback when localStorage is missing
export function ambienceVolume(slot) {
  try {
    const v = parseInt(localStorage.getItem(`${KEY}_${slot}`) ?? localStorage.getItem(KEY), 10);
    if (Number.isFinite(v)) return Math.max(0, Math.min(100, v));
  } catch { /* no storage: memory only */ }
  return memVolume[slot] ?? 50;
}
export function setAmbienceVolume(slot, v) {
  memVolume[slot] = v;
  try { localStorage.setItem(`${KEY}_${slot}`, String(v)); } catch { /* no storage: memory only */ }
  apply();
}

const wanted = { sound: null, music: null };
const level = { sound: 50, music: 50 }; // the room's; 50 is as loud as it was made to be
const playing = {}; // slot → {id, src, gain} once its file is there; src null while it loads

// a: {sound, soundAt, music, musicAt}: each an id of AMBIENCE or null, and 0 to 100; null for silence
export function setAmbience(a) {
  for (const slot of Object.keys(wanted)) {
    wanted[slot] = AMBIENCE[a?.[slot]]?.slot === slot ? a[slot] : null;
    level[slot] = a?.[`${slot}At`] ?? 50;
  }
  apply();
}
// What can be heard right now, by slot.
export const heardNow = () => Object.fromEntries(Object.keys(wanted).map(slot => [slot, playing[slot]?.src ? playing[slot].id : null]));

const loudness = (slot, id) => Math.min(GAIN_MAX, AMBIENCE[id].volume * (level[slot] / 50) * (ambienceVolume(slot) / 100) ** 2 * 2); // squared: even steps to the ear

function fadeTo(c, param, value, seconds) {
  param.cancelScheduledValues(c.currentTime);
  param.setTargetAtTime(value, c.currentTime, seconds / 4);
}

// Makes what plays match what is wanted.
function apply() {
  try {
    for (const slot of Object.keys(wanted)) {
      const silent = isMuted() || ambienceVolume(slot) === 0 || level[slot] === 0;
      const id = silent ? null : wanted[slot], now = playing[slot];
      if (now && now.id === id) {
        if (now.src) fadeTo(now.src.context, now.gain.gain, loudness(slot, id), 0.2);
        continue;
      }
      if (now) stop(slot, silent ? 0.2 : FADE_S);
      if (id) start(slot, id);
    }
  } catch { /* audio must never break play */ }
}
onMuteChange(apply);

function stop(slot, seconds) {
  const { src, gain } = playing[slot];
  delete playing[slot];
  if (!src) return; // it was still loading: start() sees that it is no longer wanted
  fadeTo(src.context, gain.gain, 0, seconds);
  src.stop(src.context.currentTime + seconds * 2);
}

async function start(slot, id) {
  const a = audio();
  if (!a) return;
  const entry = playing[slot] = { id, src: null, gain: null };
  try {
    const buffer = await load(a.c, id);
    if (playing[slot] !== entry) return;
    entry.gain = a.c.createGain();
    entry.gain.gain.value = 0;
    entry.gain.connect(a.out);
    const src = a.c.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(entry.gain);
    src.start(); // before the first click the audio stands still, and this with it
    entry.src = src;
    fadeTo(a.c, entry.gain.gain, loudness(slot, id), FADE_S);
  } catch {
    if (playing[slot] === entry) delete playing[slot]; // tried again at the next change
  }
}

// Only the last few are kept: a loop takes megabytes once it is unpacked.
const loaded = new Map(); // id → promise of its AudioBuffer
const KEEP = 3;
function load(c, id) {
  const known = loaded.get(id);
  loaded.delete(id);
  const buffer = known || unpack(c, id);
  loaded.set(id, buffer); // now the newest
  buffer.catch(() => loaded.delete(id));
  while (loaded.size > KEEP) loaded.delete(loaded.keys().next().value);
  return buffer;
}
async function unpack(c, id) {
  const res = await fetch(new URL(`../../sounds/ambience/${id}.mp3`, import.meta.url));
  if (!res.ok) throw new Error(res.status);
  const raw = await c.decodeAudioData(await res.arrayBuffer());
  const channels = Array.from({ length: Math.min(2, raw.numberOfChannels) }, (_, i) => raw.getChannelData(i));
  const parts = channels.map(heard).filter(([first, end]) => end > first);
  if (!parts.length) throw new Error('silent');
  const first = Math.min(...parts.map(p => p[0])), end = Math.max(...parts.map(p => p[1]));
  const looped = seamless(channels.map(x => x.subarray(first, end)), AMBIENCE[id].blend * raw.sampleRate);
  const buffer = c.createBuffer(looped.length, looped[0].length, raw.sampleRate);
  looped.forEach((x, i) => buffer.copyToChannel(x, i));
  return buffer;
}
