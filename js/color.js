// Colours for the picker: '#rrggbb' to hue, strength and brightness and back,
// and the colours someone saved for later. Pure: no DOM, no Firebase.
import { clamp, isColor } from './fx/kit.js';

export const MAX_SAVED = 16;

// → { h: 0 to 360, s: 0 to 1, v: 0 to 1 }. A grey has no hue: 0.
export function hexToHsv(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: v ? d / v : 0, v };
}

export function hsvToHex({ h, s, v }) {
  const part = n => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * clamp(Math.min(k, 4 - k))) * 255).toString(16).padStart(2, '0');
  };
  return `#${part(5)}${part(3)}${part(1)}`;
}

// What someone typed → '#rrggbb', or null. The # may be missing.
export function typedColor(text) {
  const hex = `#${String(text).trim().replace(/^#/, '')}`.toLowerCase();
  return isColor(hex) ? hex : null;
}

// Saved colours are kept as users/<uid>/colors/c<rrggbb>: when it was saved.
export const savedKey = hex => `c${hex.slice(1).toLowerCase()}`;
export const savedColors = stored => Object.entries(stored || {})
  .map(([key, at]) => [`#${key.slice(1)}`, Number(at) || 0])
  .filter(([hex]) => isColor(hex))
  .sort((a, b) => a[1] - b[1])
  .map(([hex]) => hex);
