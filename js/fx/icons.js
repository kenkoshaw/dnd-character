// The picture of each attack effect, for the skill cards, used as an <img>
// address. Most effects make their own, in the chosen colour; the first ones have a small painting here, built as SVG text (pure, works in Node).
import { effectById, effectColor } from './catalogue.js';
import { paintStill } from './stage.js';
import { svgStill } from './effects.js';

// bg: the glow behind it, from its bright middle to its dark edge.
// glow: shapes drawn blurred under the art. art: the picture (64×64).
const ICONS = {
  arrow: {
    bg: ['#d9e88a', '#5f8a2c', '#0f1c08'],
    glow: '<path d="M4 60 60 4" stroke="#f6ffc0" stroke-width="7"/>',
    art: `<path d="M20 8C44 8 56 20 56 44" fill="none" stroke="#1a0f05" stroke-width="7" stroke-linecap="round"/>
      <path d="M21 8C44 9 55 20 56 43" fill="none" stroke="#a8682c" stroke-width="3.4" stroke-linecap="round"/>
      <path d="M22 7C43 8 55 18 57 40" fill="none" stroke="#f3cf8a" stroke-width="1"/>
      <path d="M20 8 17 47 56 44" fill="none" stroke="#fdfbe6" stroke-width="1"/>
      <path d="M10 54 50 14" stroke="#1a0f05" stroke-width="4.6"/><path d="M10 54 50 14" stroke="#e2b877" stroke-width="2.2"/>
      <path d="M59 5 54 20 44 10Z" fill="#f7fbff" stroke="#1a0f05" stroke-width="1.4"/><path d="M59 5 54 20 49 15Z" fill="#8f9ba8"/>
      <path d="m17 47-9 1-4 7 8-1Zm0 0-1 9-7 4 1-8Z" fill="#c33a2c" stroke="#1a0f05" stroke-width="1"/>`,
  },
  bolt: {
    bg: ['#c9d6e6', '#4d617c', '#0b1018'],
    glow: '<path d="M2 62 52 12" stroke="#e8f2ff" stroke-width="9"/>',
    art: `<path d="M2 50 34 22M14 62 42 34" stroke="#dfeaf8" stroke-width="1.6" opacity=".75"/>
      <path d="M8 56 44 20" stroke="#0a0c12" stroke-width="8"/><path d="M8 56 44 20" stroke="#6b4322" stroke-width="5"/><path d="M8 54 43 19" stroke="#c28d55" stroke-width="1.4"/>
      <path d="M61 3 54 29 48 24 40 16 35 10Z" fill="#dfe7f0" stroke="#0a0c12" stroke-width="1.8" stroke-linejoin="round"/><path d="M61 3 54 29 44 20Z" fill="#6d7b8e"/><path d="M61 3 44 20" stroke="#fff" stroke-width="1"/>
      <path d="m18 46-13-2-3 6 9 3Zm0 0 2 13-6 3-3-9Z" fill="#33507a" stroke="#0a0c12" stroke-width="1.2"/>`,
  },
  dagger: {
    bg: ['#f0cf9a', '#8a5128', '#1a0b05'],
    glow: '<path d="M8 6C40 8 58 24 58 58" fill="none" stroke="#ffe9c4" stroke-width="6"/>',
    art: `<path d="M8 7C38 8 57 26 58 57" fill="none" stroke="#fff3dc" stroke-width="1.5" opacity=".8"/>
      <path d="M57 5 48 32 24 44 20 40 32 16Z" fill="#e9eef5" stroke="#160a05" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M57 5 48 32 24 44 22 42Z" fill="#8391a4"/><path d="M55 8 25 39" stroke="#fff" stroke-width="1.3"/>
      <path d="m14 33 17 17" stroke="#160a05" stroke-width="7.5" stroke-linecap="round"/><path d="m14 33 17 17" stroke="#e0a63c" stroke-width="4.4" stroke-linecap="round"/><path d="m14 32 16 16" stroke="#fff0b0" stroke-width="1"/>
      <path d="M21 43 9 55" stroke="#160a05" stroke-width="8"/><path d="M21 43 9 55" stroke="#7a2020" stroke-width="5"/><path d="m18 43 4 3m-7 0 4 3m-7 0 4 3" stroke="#2c0808" stroke-width="1.4"/>
      <circle cx="8" cy="56" r="4.4" fill="#e0a63c" stroke="#160a05" stroke-width="1.5"/>`,
  },
  firebolt: {
    bg: ['#ffb347', '#a32a08', '#1c0402'],
    glow: '<path d="M4 62 42 22" stroke="#ff7a1a" stroke-width="20"/><circle cx="43" cy="21" r="15" fill="#ffd257"/>',
    art: `<path d="M2 62C10 46 14 40 22 32 20 22 32 8 46 7 56 8 60 18 56 28 52 38 42 44 33 42 24 48 18 54 2 62Z" fill="#d93a06"/>
      <path d="M8 58C16 46 20 42 26 34 25 24 34 12 46 11 54 13 56 20 53 27 49 35 41 39 33 38 26 44 20 50 8 58Z" fill="#ff8a16"/>
      <path d="M18 48C24 40 28 38 31 32 32 23 38 16 46 15 52 17 52 22 49 27 45 32 40 34 35 34 30 38 26 43 18 48Z" fill="#ffd34a"/>
      <circle cx="43" cy="22" r="6" fill="#fffbe0"/>
      <path d="M4 40c6-2 8-6 14-8-4 5-8 7-14 8Zm18 20c2-6 6-8 8-14 1 7-3 10-8 14Z" fill="#ff8a16"/>
      <g fill="#ffe08a"><circle cx="12" cy="28" r="1.5"/><circle cx="36" cy="54" r="1.6"/><circle cx="8" cy="50" r="1.2"/><circle cx="24" cy="14" r="1.2"/></g>`,
  },
  fireball: {
    bg: ['#ffcf5a', '#c23c06', '#200502'],
    glow: '<circle cx="32" cy="33" r="24" fill="#ff9a1f"/>',
    art: `<path d="M32 3c2 7 7 8 11 5 0 6 5 8 11 7-2 6 2 9 7 11-5 3-6 8-3 13-6 0-8 4-8 9-6-2-9 2-11 9-4-5-9-5-14-1 0-6-5-9-11-8 2-6-1-9-7-12 5-2 6-7 4-12 6 1 9-3 9-9 5 2 10-2 12-12Z" fill="#b92304"/>
      <path d="M32 11c2 5 6 6 9 4 0 5 4 7 9 7-2 4 1 8 4 10-5 2-6 6-4 10-5 0-8 3-8 7-5-1-8 1-10 6-3-4-8-4-12-1 0-5-4-7-8-7 2-5 0-8-4-10 4-2 5-6 3-10 5 1 8-2 9-7 5 1 9-2 12-9Z" fill="#ff7a12"/>
      <circle cx="32" cy="34" r="15" fill="#ffc531"/><path d="M22 36c0-8 7-13 14-11 6 2 8 9 4 14-5 5-18 5-18-3Z" fill="#fff3b0"/><circle cx="31" cy="33" r="5" fill="#fff"/>
      <path d="M20 44c5 5 16 6 22 1-4 7-17 8-22-1Z" fill="#e85a08"/>`,
  },
  missile: {
    bg: ['#a9dcff', '#2c62c4', '#060b2a'],
    glow: '<path d="M4 58C14 34 28 22 48 14M10 62C24 46 36 40 54 34M2 44C10 24 20 14 36 6" fill="none" stroke="#7fd0ff" stroke-width="7"/>',
    art: `<g fill="none" stroke-linecap="round"><path d="M3 58C14 36 26 24 44 16M12 62C26 48 36 42 50 36M2 42C8 26 18 14 30 8" stroke="#4aa8ff" stroke-width="4"/>
      <path d="M8 50C18 34 28 24 44 16M20 55C30 46 38 41 50 36M5 35C11 23 20 13 30 8" stroke="#e6f7ff" stroke-width="1.8"/></g>
      <g fill="#fff" stroke="#bfe6ff" stroke-width="1"><path d="M56 10 46 23 45 17 38 14Z"/><path d="M62 32 49 42 49 36 43 32Z"/><path d="M42 2 33 14 31 9 25 6Z"/></g>
      <g fill="#dff4ff"><circle cx="24" cy="44" r="1.4"/><circle cx="34" cy="28" r="1.2"/><circle cx="16" cy="18" r="1.2"/><circle cx="40" cy="50" r="1.3"/><circle cx="54" cy="50" r="1"/></g>`,
  },
  lightning: {
    bg: ['#c9ccff', '#4a45b8', '#090722'],
    glow: '<path d="M40 2 20 32H33L20 62" fill="none" stroke="#b9c4ff" stroke-width="13"/>',
    art: `<path d="M33 20 14 14 10 20 2 17M36 34 50 32 54 40 62 38M26 46 40 50 44 58" fill="none" stroke="#dfe3ff" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M46 1 17 33 29 34 14 63 49 26 36 25Z" fill="#7f88ff" stroke="#17124d" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M43 6 22 31 33 32 21 53 44 28 32 27Z" fill="#fff"/><path d="M43 6 34 24 44 28 21 53 38 29 28 29Z" fill="#ffe98a" opacity=".85"/>`,
  },
  ice: {
    bg: ['#e2fbff', '#3f97bd', '#041a2a'],
    glow: '<path d="M32 60 32 6M32 60 12 22M32 60 54 24" stroke="#d8fbff" stroke-width="10"/>',
    art: `<g stroke="#06283c" stroke-width="1.4" stroke-linejoin="round"><path d="M8 20 20 28 31 60 22 58Z" fill="#7fcdea"/><path d="M57 18 46 27 33 60 43 57Z" fill="#5fb4d8"/>
      <path d="M32 3 42 20 38 61H27L22 20Z" fill="#c9f3ff"/><path d="M4 42 13 44 25 61H16Z" fill="#9fe0f4"/><path d="M61 42 52 44 40 61H50Z" fill="#7fcdea"/></g>
      <path d="M32 3 42 20 38 61H32L34 21Z" fill="#6cc0e0"/><path d="M32 4 24 20 28 54" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M10 22 24 52M55 21 45 32" stroke="#fff" stroke-width="1.1"/>
      <path d="M50 6v8m-4-4h8M12 6v6m-3-3h6" stroke="#fff" stroke-width="1.2"/>`,
  },
  acid: {
    bg: ['#e6ff8a', '#5c9a12', '#0c1a02'],
    glow: '<circle cx="32" cy="36" r="20" fill="#b8ff3a"/>',
    art: `<path d="M32 12c4 0 4 9 9 9s9-9 13-6-3 9-1 13 9 4 8 9-9 3-11 7 5 10 1 13-9-5-14-4-6 9-10 8-2-9-7-11-12 4-14-1 6-6 6-11-9-6-7-11 9 0 13-3 4-12 14-12Z" fill="#2f5c06" stroke="#0c1a02" stroke-width="1.6"/>
      <path d="M32 18c3 1 5 8 10 8 4 0 7-6 9-5s-3 6-1 10 6 4 6 6-7 3-9 7 2 7 0 8-7-3-11-2-5 6-8 5-2-7-6-9-9 2-10-1 5-6 5-10-6-6-5-9 7 1 11-2 5-7 9-6Z" fill="#8fdc1e"/>
      <path d="M22 28c4-5 12-6 16-2-6-1-12 1-14 6-2 3-5 0-2-4Z" fill="#f4ffc0"/><circle cx="36" cy="40" r="4" fill="#d8ff6a" stroke="#4a8a0a"/><circle cx="27" cy="42" r="2.4" fill="#d8ff6a" stroke="#4a8a0a"/><circle cx="43" cy="33" r="2" fill="#f4ffc0"/>
      <g fill="#a6ee2c" stroke="#0c1a02"><circle cx="11" cy="12" r="3.6"/><circle cx="52" cy="6" r="2.6"/><circle cx="7" cy="55" r="3"/><circle cx="58" cy="57" r="2.4"/></g>`,
  },
  eldritch: {
    bg: ['#e6a8ff', '#7420b8', '#12031f'],
    glow: '<circle cx="32" cy="32" r="19" fill="#c65bff"/><path d="M2 60 62 4" stroke="#d98cff" stroke-width="6"/>',
    art: `<g fill="none" stroke="#1c0430" stroke-width="6" stroke-linecap="round"><path d="M22 24C12 22 10 12 2 12M42 24C48 14 56 16 60 6M22 42C14 44 14 56 4 58M42 42c10 0 8 12 20 12M32 18C30 10 36 8 32 1M32 48c2 6-4 8 0 15"/></g>
      <g fill="none" stroke="#d17bff" stroke-width="2.2" stroke-linecap="round"><path d="M22 24C12 22 10 12 2 12M42 24C48 14 56 16 60 6M22 42C14 44 14 56 4 58M42 42c10 0 8 12 20 12M32 18C30 10 36 8 32 1M32 48c2 6-4 8 0 15"/></g>
      <circle cx="32" cy="33" r="17" fill="#2a0647" stroke="#e9b6ff" stroke-width="1.6"/><path d="M17 33C24 21 40 21 47 33 40 45 24 45 17 33Z" fill="#b13cf0"/><path d="M20 33C26 25 38 25 44 33 38 41 26 41 20 33Z" fill="#f3c9ff"/>
      <circle cx="32" cy="33" r="7" fill="#7dff9a"/><path d="M32 26c3 4 3 10 0 14-3-4-3-10 0-14Z" fill="#12031f"/><circle cx="29.5" cy="30" r="1.4" fill="#fff"/>`,
  },
  radiant: {
    bg: ['#fffbe0', '#d99a26', '#2c1502'],
    glow: '<path d="M22 0H42L50 64H14Z" fill="#fff3b8"/><circle cx="32" cy="24" r="16" fill="#fff"/>',
    art: `<path d="M26 22H38L47 64H17Z" fill="#fff6cc" opacity=".85"/><path d="M29 22H35L39 64H25Z" fill="#fff"/>
      <g fill="#ffdf73" stroke="#8a4c06" stroke-width=".9" stroke-linejoin="round"><path d="M32 1 35 13H29Z"/><path d="M50 6 43 17 38 12Z"/><path d="M14 6 21 17 26 12Z"/><path d="M58 24 45 27V20Z"/><path d="M6 24 19 27V20Z"/><path d="M52 42 40 35 45 31Z"/><path d="M12 42 24 35 19 31Z"/></g>
      <circle cx="32" cy="24" r="11.5" fill="#ffe588" stroke="#8a4c06" stroke-width="1.4"/><circle cx="32" cy="24" r="7.5" fill="#fffdf0"/>
      <g fill="#fffbe0"><circle cx="10" cy="54" r="1.4"/><circle cx="54" cy="55" r="1.6"/><circle cx="48" cy="50" r="1"/><circle cx="16" cy="48" r="1"/></g>`,
  },
  slash: {
    bg: ['#ffd0c0', '#8e2a24', '#160405'],
    glow: '<path d="M4 44C16 64 52 58 60 16" fill="none" stroke="#fff" stroke-width="8"/>',
    art: `<path d="M3 40C12 66 58 62 61 12 54 46 24 58 3 40Z" fill="#fff"/><path d="M8 45C20 60 50 56 59 22 50 46 28 54 8 45Z" fill="#ffc9b8"/>
      <path d="M53 4 57 8 26 43 19 36Z" fill="#e6edf6" stroke="#120405" stroke-width="1.7" stroke-linejoin="round"/><path d="M57 8 26 43 22 39.5 55 6Z" fill="#8796ab"/><path d="M53 6 22 37" stroke="#fff" stroke-width="1.2"/>
      <path d="m13 32 17 17" stroke="#120405" stroke-width="7" stroke-linecap="round"/><path d="m13 32 17 17" stroke="#d9a441" stroke-width="4" stroke-linecap="round"/><path d="m13 31 16 16" stroke="#fff0b8" stroke-width=".9"/>
      <path d="M20 42 10 52" stroke="#120405" stroke-width="7"/><path d="M20 42 10 52" stroke="#4b2a1a" stroke-width="4.4"/><circle cx="8.5" cy="53.5" r="3.8" fill="#d9a441" stroke="#120405" stroke-width="1.4"/>`,
  },
  punch: {
    bg: ['#ffe9a0', '#c4731a', '#231003'],
    glow: '<circle cx="34" cy="32" r="22" fill="#fff0a8"/>',
    art: `<path d="M33 0 37 12 46 3 46 14 58 8 52 20 64 22 53 29 64 38 52 40 58 53 45 47 43 60 34 50 26 62 23 49 10 55 15 42 1 41 12 33 1 23 14 21 8 8 21 13 24 2 30 12Z" fill="#fff3b8" opacity=".9"/>
      <path d="M17 26c0-4 6-5 8-2 1-5 8-5 9-1 2-4 9-3 9 1 3-2 8 0 8 4v12c0 9-6 14-15 14H27c-5 0-8-4-10-8l-3-9c-1-4 0-8 3-11Z" fill="#c9834f" stroke="#1d0c03" stroke-width="2" stroke-linejoin="round"/>
      <path d="M17 27c1-4 6-4 7-1v9c-2 2-6 2-8 0ZM26 24c1-4 7-4 8 0v11c-2 2-6 2-8 0ZM35 24c1-3 7-3 8 1v10c-2 2-6 2-8 0ZM44 28c1-3 6-2 6 1v7c-1 2-4 2-6 0Z" fill="#eeb27c"/>
      <path d="M25 26v10M34.5 25v11M43.5 27v10" stroke="#1d0c03" stroke-width="1.5"/><path d="M15 38c6 3 16 0 22 1 5 1 5 7 0 8-6 1-10 0-15 2" fill="#eeb27c" stroke="#1d0c03" stroke-width="1.7" stroke-linecap="round"/>
      <path d="M18 27c1-2 4-2 5 0M27 24c1-2 5-2 6 0M36 24c1-2 5-2 6 0" fill="none" stroke="#ffe0bd" stroke-width="1.3"/>`,
  },
  claws: {
    bg: ['#ff8a6a', '#8c0f14', '#160204'],
    glow: '<path d="M18 4 6 52M36 4 24 60M54 6 42 60" stroke="#ff5a3c" stroke-width="9"/>',
    art: `<g fill="#1a0204"><path d="M23 1C24 22 16 40 3 57 6 36 10 18 23 1Z"/><path d="M41 1C43 24 35 46 20 63 22 40 27 20 41 1Z"/><path d="M60 4C61 26 54 46 39 62 41 40 46 22 60 4Z"/></g>
      <g fill="#ff3a26"><path d="M22 5C22 22 15 38 6 52 9 35 13 20 22 5Z"/><path d="M40 5C41 24 34 44 23 58 25 40 29 22 40 5Z"/><path d="M59 8C59 27 53 44 42 57 44 40 48 24 59 8Z"/></g>
      <g fill="#ffe9d8"><path d="M21 10C20 24 15 36 9 46 12 34 15 22 21 10Z"/><path d="M39 10C38 26 33 40 27 50 29 38 32 24 39 10Z"/><path d="M58 13C57 28 52 40 46 50 48 38 51 25 58 13Z"/></g>
      <g fill="#e01f1a"><circle cx="13" cy="60" r="1.8"/><circle cx="33" cy="61" r="1.3"/><circle cx="52" cy="58" r="1.7"/><circle cx="50" cy="3" r="1.2"/></g>`,
  },
};

const svg = ({ bg, glow, art }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128"><defs>
<radialGradient id="b" cx=".5" cy=".46" r=".72"><stop offset="0" stop-color="${bg[0]}"/><stop offset=".42" stop-color="${bg[1]}"/><stop offset="1" stop-color="${bg[2]}"/></radialGradient>
<radialGradient id="v" r=".76"><stop offset=".56" stop-opacity="0"/><stop offset="1" stop-opacity=".72"/></radialGradient>
<filter id="s" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".02 .16" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.6 0 0 0 -1.05"/></filter>
<filter id="g" filterUnits="userSpaceOnUse" x="-16" y="-16" width="96" height="96"><feGaussianBlur stdDeviation="3.4"/></filter>
<filter id="r" x="-.1" y="-.1" width="1.2" height="1.2"><feTurbulence type="fractalNoise" baseFrequency=".11" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.6" xChannelSelector="R" yChannelSelector="G"/></filter></defs>
<rect width="64" height="64" fill="url(#b)"/><g transform="rotate(-38 32 32)"><rect x="-20" y="-20" width="104" height="104" filter="url(#s)" opacity=".5"/></g>
<g filter="url(#g)" opacity=".85">${glow}</g><g filter="url(#r)">${art}</g><rect width="64" height="64" fill="url(#v)"/></svg>`;

const made = new Map();

// The picture of an effect, as an <img src>, in the colour chosen for it if
// that may change. Unknown ids get the picture of the effect that would play
// for them (effectById).
export function effectIcon(id, color = null) {
  const def = effectById(id), tint = effectColor(def, color), key = `${def.id} ${tint}`;
  if (!made.has(key)) {
    if (made.size > 300) made.clear(); // dragging through a colour picker
    made.set(key, def.svg ? svgStill(def, tint) : def.paint ? paintStill(def, tint) : `data:image/svg+xml,${encodeURIComponent(svg(ICONS[def.id]).replace(/\s+/g, ' '))}`);
  }
  return made.get(key);
}

export const ICON_IDS = Object.freeze(Object.keys(ICONS));
