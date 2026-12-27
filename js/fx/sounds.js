// The sounds. A few are recordings (sounds/*.mp3), the rest are made here with
// the Web Audio API. Safe to import anywhere: nothing here touches the DOM or
// audio until a sound is played, and every entry point swallows audio errors.
import { heard, stretch } from './stretch.js';

const KEY = 'vtt_sound'; // localStorage: 'off' = muted, anything else = on

let ac = null;          // the one shared AudioContext
let master = null;
let noiseBuf = null;
let unavailable = false;
let memMuted = false;   // fallback when localStorage is missing

export function isMuted() {
  try { return localStorage.getItem(KEY) === 'off'; } catch { return memMuted; }
}

export function setMuted(muted) {
  memMuted = Boolean(muted);
  try { localStorage.setItem(KEY, muted ? 'off' : 'on'); } catch { /* no storage: memory only */ }
}

function ctx() {
  if (ac || unavailable) return ac;
  try {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) { unavailable = true; return null; }
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.5;
    master.connect(ac.destination);
    Object.keys(RECORDED).forEach(load);
  } catch {
    unavailable = true;
    ac = null;
  }
  return ac;
}

// Browsers only allow audio after a user gesture: create and resume on a
// press, release, touch end or key. iOS does not count pointerdown as a
// gesture, so listen to all of them until the context is really running.
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'keydown'];
function stopUnlocking() {
  for (const t of UNLOCK_EVENTS) document.removeEventListener(t, unlock, true);
}
function unlock() {
  try {
    const c = ctx();
    if (!c || c.state === 'running') { stopUnlocking(); return; }
    c.resume().then(() => { if (c.state === 'running') stopUnlocking(); }).catch(() => {});
  } catch { /* ignore */ }
}
if (typeof document !== 'undefined' && document.addEventListener) {
  for (const t of UNLOCK_EVENTS) document.addEventListener(t, unlock, { capture: true, passive: true });
}

function noise(c) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 1.6), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// Gain envelope: silent -> peak over `att`, then exponential fade to silence
// at `dur`. Returns the gain node (already wired to master).
function env(c, t, dur, vol, att) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + Math.min(att, dur * 0.8));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(master);
  return g;
}

// Oscillator with a pitch sweep f0 -> f1 and an optional low-pass.
function tone(c, t, { type = 'sine', f0, f1 = f0, dur = 0.2, vol = 0.3, att = 0.004, lp = 0, at = 0 }) {
  const s = t + at;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, s);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, s + dur);
  const g = env(c, s, dur, vol, att);
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f); f.connect(g);
  } else o.connect(g);
  o.start(s);
  o.stop(s + dur + 0.03);
}

// Filtered noise burst with a cutoff sweep f0 -> f1.
function hiss(c, t, { kind = 'bandpass', f0, f1 = f0, q = 1, dur = 0.2, vol = 0.3, att = 0.004, at = 0 }) {
  const s = t + at;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = kind;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, s);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, s + dur);
  const g = env(c, s, dur, vol, att);
  src.connect(f); f.connect(g);
  src.start(s, Math.random() * 0.5);
  src.stop(s + dur + 0.03);
}

// The sounds that are recordings, sounds/<id>.mp3: how loud each plays, the sound
// from SOUNDS that plays instead until its file has loaded, or if it can't, and what
// it is made to last as long as, if anything: the 'flight' of a shot, or the whole
// 'effect', which goes on after it lands.
export const RECORDED = {
  arrow: [1, 'twang', 'flight'], dagger: [1, 'whoosh', 'flight'], crossbow: [1, 'thunk', 'flight'], throw: [1.3, 'whoosh', 'flight'],
  claw1: [0.8, 'claw'], claw2: [1.8, 'claw'], punch1: [0.5, 'punch'], punch2: [0.5, 'punch'],
  fireball: [1.2, 'fire', 'effect'], 'fireball-rolling': [1.1, 'fire', 'effect'], shadow: [1, 'magic', 'effect'],
  lightning1: [1, 'thunder', 'effect'], lightning2: [1, 'thunder', 'effect'], 'ice-shot': [0.5, 'ice'], 'ice-hit': [0.6, 'ice'],
  sword: [1, 'swish'], heavy: [1, 'swish'], stab: [0.6, 'swish'], buff: [0.7, 'magic'],
  hit1: [0.6, 'thud1'], hit2: [0.6, 'thud2'], hit3: [0.6, 'thud3'], 'wall-metal': [3, 'thunk'], 'wall-blunt': [0.8, 'thunk'],
  'death-small': [1.2, 'death'], 'death-large': [0.8, 'death'],
};
const recordings = new Map(); // id -> { samples, rate } without the silence round it, or null while it loads

async function load(id) {
  if (recordings.has(id)) return;
  recordings.set(id, null);
  try {
    const res = await fetch(new URL(`../../sounds/${id}.mp3`, import.meta.url));
    if (!res.ok) throw new Error(res.status);
    const buffer = await ac.decodeAudioData(await res.arrayBuffer());
    const all = buffer.getChannelData(0);
    recordings.set(id, { samples: all.slice(...heard(all)), rate: buffer.sampleRate });
  } catch {
    recordings.delete(id); // tried again the next time it is asked for
  }
}

// lasts: seconds to stretch or squeeze it to, or 0 for as it was recorded.
function playRecording(c, t, id, lasts) {
  const { samples, rate } = recordings.get(id);
  const fitted = lasts ? stretch(samples, lasts * rate, rate) : samples;
  const buffer = c.createBuffer(1, fitted.length, rate);
  buffer.copyToChannel(fitted, 0);
  const src = c.createBufferSource(), g = c.createGain();
  src.buffer = buffer;
  g.gain.value = RECORDED[id][0];
  src.connect(g); g.connect(master);
  src.start(t);
}

const SOUNDS = {
  // bowstring: a quick falling pluck plus a tiny click
  twang: (c, t) => {
    tone(c, t, { type: 'triangle', f0: 520, f1: 330, dur: 0.4, vol: 0.45, att: 0.003 });
    tone(c, t, { type: 'sawtooth', f0: 260, f1: 165, dur: 0.3, vol: 0.12, lp: 900 });
    hiss(c, t, { f0: 2800, q: 3, dur: 0.04, vol: 0.25 });
  },
  // crossbow release: low thump
  thunk: (c, t) => {
    tone(c, t, { f0: 150, f1: 45, dur: 0.18, vol: 0.7 });
    hiss(c, t, { kind: 'lowpass', f0: 500, dur: 0.07, vol: 0.35 });
  },
  // something big passing: noise swell that sweeps up then settles
  whoosh: (c, t) => hiss(c, t, { f0: 250, f1: 1800, q: 0.8, dur: 0.55, vol: 0.5, att: 0.2 }),
  // roaring flame with a few crackles
  fire: (c, t) => {
    hiss(c, t, { kind: 'lowpass', f0: 3000, f1: 500, dur: 0.75, vol: 0.45, att: 0.04 });
    tone(c, t, { type: 'sawtooth', f0: 80, f1: 55, dur: 0.6, vol: 0.25, lp: 300 });
    for (const at of [0.1, 0.25, 0.4]) hiss(c, t, { kind: 'highpass', f0: 4000, dur: 0.03, vol: 0.25, at });
  },
  // electric zap: fast falling buzz
  zap: (c, t) => {
    tone(c, t, { type: 'sawtooth', f0: 2400, f1: 90, dur: 0.22, vol: 0.35 });
    tone(c, t, { type: 'square', f0: 1200, f1: 60, dur: 0.15, vol: 0.12 });
    hiss(c, t, { kind: 'highpass', f0: 3000, dur: 0.12, vol: 0.3 });
  },
  // crack then long low rumble
  thunder: (c, t) => {
    hiss(c, t, { f0: 1500, dur: 0.08, vol: 0.5 });
    hiss(c, t, { kind: 'lowpass', f0: 400, f1: 90, dur: 1.5, vol: 0.9, att: 0.05 });
    tone(c, t, { f0: 55, f1: 35, dur: 1.1, vol: 0.5 });
  },
  // glassy pings and a hiss of frost
  ice: (c, t) => {
    [2600, 3400, 4200].forEach((f0, i) => tone(c, t, { f0, dur: 0.35, vol: 0.16, at: i * 0.05 }));
    hiss(c, t, { kind: 'highpass', f0: 7000, dur: 0.12, vol: 0.15 });
  },
  // wet slap with two bubbles
  splash: (c, t) => {
    hiss(c, t, { f0: 1400, f1: 500, q: 0.7, dur: 0.45, vol: 0.5, att: 0.02 });
    tone(c, t, { f0: 500, f1: 1100, dur: 0.08, vol: 0.18, at: 0.08 });
    tone(c, t, { f0: 380, f1: 900, dur: 0.08, vol: 0.18, at: 0.17 });
  },
  // rising sparkle arpeggio
  magic: (c, t) => {
    [660, 880, 1320, 1760].forEach((f0, i) => tone(c, t, { f0, dur: 0.3, vol: 0.18, at: i * 0.07 }));
    tone(c, t, { type: 'triangle', f0: 1760, f1: 2200, dur: 0.5, vol: 0.08 });
  },
  // blade through air: short sharp high sweep
  swish: (c, t) => hiss(c, t, { f0: 2200, f1: 6500, q: 2.5, dur: 0.16, vol: 0.5, att: 0.02 }),
  // fist: deep thud plus a smack
  punch: (c, t) => {
    tone(c, t, { f0: 170, f1: 45, dur: 0.16, vol: 0.8 });
    hiss(c, t, { kind: 'lowpass', f0: 1000, dur: 0.09, vol: 0.5 });
  },
  // three fast scrapes
  claw: (c, t) => {
    for (let i = 0; i < 3; i++) hiss(c, t, { kind: 'highpass', f0: 5000, f1: 3000, dur: 0.07, vol: 0.35, at: i * 0.075 });
  },
  // a monster dies: a falling growl, a thud and a last low toll
  death: (c, t) => {
    tone(c, t, { type: 'sawtooth', f0: 240, f1: 45, dur: 0.7, vol: 0.4, att: 0.02, lp: 700 });
    hiss(c, t, { kind: 'lowpass', f0: 900, f1: 150, dur: 0.6, vol: 0.35, att: 0.05 });
    tone(c, t, { f0: 110, f1: 35, dur: 0.3, vol: 0.8, at: 0.5 });
    tone(c, t, { type: 'triangle', f0: 98, dur: 1.1, vol: 0.3, at: 0.55 });
  },
  // map ping: two clear bell notes
  ping: (c, t) => {
    tone(c, t, { f0: 988, dur: 0.25, vol: 0.3 });
    tone(c, t, { f0: 1480, dur: 0.5, vol: 0.3, at: 0.1 });
  },
  // three different "ouch" thuds
  thud1: (c, t) => {
    hiss(c, t, { kind: 'lowpass', f0: 1800, f1: 600, dur: 0.12, vol: 0.6 });
    tone(c, t, { f0: 220, f1: 90, dur: 0.12, vol: 0.5 });
  },
  thud2: (c, t) => {
    tone(c, t, { type: 'square', f0: 130, f1: 55, dur: 0.12, vol: 0.25, lp: 700 });
    hiss(c, t, { f0: 900, q: 1.5, dur: 0.09, vol: 0.45 });
  },
  thud3: (c, t) => {
    tone(c, t, { type: 'sawtooth', f0: 300, f1: 80, dur: 0.16, vol: 0.22, lp: 1500 });
    hiss(c, t, { kind: 'highpass', f0: 2500, dur: 0.06, vol: 0.35 });
    tone(c, t, { f0: 90, f1: 40, dur: 0.2, vol: 0.5 });
  },
};

export const SOUND_IDS = Object.freeze([...Object.keys(RECORDED), ...Object.keys(SOUNDS)]);
export const HIT_SOUND_IDS = Object.freeze(['hit1', 'hit2', 'hit3']);

// Skills could once be given a sound of their own. Each effect now has a fixed one
// (catalogue.js); what was saved then is kept with the skill, but not played.
const SAVED_SOUNDS = ['twang', 'dagger', 'thunk', 'whoosh', 'swish', 'punch', 'claw', 'fire', 'thunder', 'zap', 'ice', 'splash', 'magic'];
export const isSavedSound = id => SAVED_SOUNDS.includes(id);

// id: a sound, or a list to pick one from at random. spans: how long the effect it
// belongs to takes, in ms: { flight, effect } (see RECORDED).
export function playSound(id, spans = {}) {
  try {
    if (Array.isArray(id)) id = id[Math.floor(Math.random() * id.length)];
    if (!SOUND_IDS.includes(id) || isMuted()) return;
    const c = ctx();
    if (!c) return;
    if (RECORDED[id]) load(id);
    const make = (c, t) => (recordings.get(id) ? playRecording(c, t, id, (spans[RECORDED[id][2]] || 0) / 1000) : (SOUNDS[id] ?? SOUNDS[RECORDED[id][1]])(c, t));
    if (c.state !== 'running') {
      // Not unlocked yet (or iOS suspended it): play once the resume lands.
      // Without a gesture the resume can stay pending for ages: a sound that
      // lands more than 1.5 s late is dropped rather than played out of the blue.
      const asked = Date.now();
      c.resume().then(() => { if (c.state === 'running' && Date.now() - asked < 1500) make(c, c.currentTime + 0.005); }).catch(() => {});
      return;
    }
    make(c, c.currentTime + 0.005);
  } catch { /* audio must never break play */ }
}

export function playHitSound() {
  playSound(HIT_SOUND_IDS);
}

// Something struck a wall. material: 'metal', 'blunt', or none for no sound.
export function playWallSound(material) {
  if (material) playSound(`wall-${material}`);
}

// size: the side of the dead monster in squares; 2 is Large.
export function playDeathSound(size) {
  playSound(size >= 2 ? 'death-large' : 'death-small');
}
