// How a token's conditions look: a small picture for each, badges on the
// token's edge with the rounds left, and what the token itself shows (stars
// round a stunned head, a stone portrait…). The movement is in css/app.css.

// In a 24×24 box, drawn in white lines on the condition's colour.
const GLYPHS = {
  blinded: '<path d="M4 12q8-8 16 0q-8 8-16 0z"/><circle cx="12" cy="12" r="2"/><path d="M5 19 19 5"/>',
  charmed: '<path fill="#fff" d="M12 19C5 14 5 11 5 9.500a3.5 3.5 0 0 1 7-1a3.5 3.5 0 0 1 7 1C19 11 19 14 12 19z"/>',
  concentrating: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="#fff"/>',
  deafened: '<path d="M8 10a4.5 4.5 0 0 1 9 0c0 3-3 3.5-3 6a2.5 2.5 0 0 1-4.5 1.500M11 10.500a1.5 1.5 0 0 1 3 0"/><path d="M5 19 19 5"/>',
  exhausted: '<path d="M6 6l6 5 6-5M6 13l6 5 6-5"/>',
  frightened: '<path fill="#fff" d="M6 19v-8a6 6 0 0 1 12 0v8l-3-2-3 2-3-2z"/><g fill="#222" stroke="none"><circle cx="9.8" cy="11" r="1.4"/><circle cx="14.2" cy="11" r="1.4"/></g>',
  grappled: '<circle cx="9" cy="12" r="4.5"/><circle cx="15" cy="12" r="4.5"/>',
  incapacitated: '<circle cx="12" cy="12" r="7"/><path d="M7 7l10 10"/>',
  invisible: '<g stroke-dasharray="2.5 2"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19a7 6 0 0 1 14 0"/></g>',
  paralysed: '<path fill="#fff" stroke-width="1" d="M13.5 4 7 13h4l-1 7 7-10h-4.500z"/>',
  petrified: '<path d="M8 5h8l4 7-4 7H8l-4-7z"/><path d="M12 5l-2 5 4 3-2 6"/>',
  poisoned: '<path fill="#fff" d="M12 4c4 5 5.5 7.5 5.5 10a5.5 5.5 0 0 1-11 0C6.5 11.5 8 9 12 4z"/>',
  prone: '<circle cx="6" cy="13" r="2.3" fill="#fff"/><path stroke-width="3.5" d="M11 14h8"/><path d="M4 18.500h16"/>',
  restrained: '<path d="M5 9h14M5 15h14M9 5v14M15 5v14"/>',
  stunned: '<path fill="#fff" stroke-width="1" d="M12 4l2.3 5.2 5.7.6-4.3 3.8 1.2 5.600L12 16.300l-4.9 2.9 1.2-5.600L4 9.800l5.7-.6z"/>',
  unconscious: '<path d="M5 9h7l-7 9h7M14.5 5H19l-4.5 6H19"/>',
};
const glyph = key => `<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[key]}</g>`;

export const conditionIcon = c => `<svg class="cond-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="${c.color}"/><g transform="translate(2.4 2.4) scale(.8)">${glyph(c.key)}</g></svg>`;

// ---- on the token: a 100×100 box, the token's circle filling it ----

const star = (x, y, r) => `<path transform="translate(${x} ${y}) scale(${r / 10})" d="M0-10 2.9-3.5 10-2.8 4.6 1.9 6.2 9 0 5.3-6.2 9-4.6 1.9-10-2.8-2.9-3.500z"/>`;
const heart = (x, y, n) => `<path class="cond-rise" style="--n:${n}" transform-origin="${x} ${y}" d="M${x} ${y + 7}c-9-6-9-9-9-11a4.5 4.5 0 0 1 9-1a4.5 4.5 0 0 1 9 1c0 2 0 5-9 11z"/>`;
const wash = (color, opacity) => `<circle cx="50" cy="50" r="42" fill="${color}" opacity="${opacity}"/>`;

const SHOWS = {
  blinded: '<path d="M10 34q40 12 80 0v17q-40 12-80 0z" fill="#16161c" stroke="#5b6170" stroke-width="1.5"/>',
  charmed: `${wash('#ff5fae', 0.22)}<g fill="#ff6fb5" stroke="#7d1a4c" stroke-width="1">${heart(28, 48, 0)}${heart(66, 40, 1)}${heart(48, 62, 2)}</g>`,
  concentrating: `<g class="cond-turn" fill="none" stroke="#6cc4ff"><circle cx="50" cy="50" r="56" stroke-width="2.5" stroke-dasharray="22 7.3"/><circle cx="50" cy="50" r="61" stroke-width="1.5" stroke-dasharray="3 9.8"/></g>`,
  frightened: wash('#6a3fc0', 0.28),
  grappled: '<path d="M8 62q42 22 84 0" fill="none" stroke="#3a220c" stroke-width="10"/><path d="M8 62q42 22 84 0" fill="none" stroke="#c98a4a" stroke-width="6" stroke-dasharray="7 3"/>',
  paralysed: `${wash('#ffd92e', 0.2)}<g class="cond-spark" fill="none" stroke="#fff27a" stroke-width="3" stroke-linejoin="round"><path d="M18 30l12 6-6 8 14 8"/><path d="M82 66l-12-4 4-9-14-5"/></g>`,
  poisoned: `${wash('#3fbf2e', 0.38)}<g fill="#a5f58a" stroke="#1f6a18" stroke-width="1.5">${[[30, 60, 6, 0], [54, 66, 8, 1], [70, 52, 5, 2]].map(([x, y, r, n]) => `<circle class="cond-rise" style="--n:${n}" cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`,
  petrified: '<path d="M34 12l6 18-10 14 14 14-6 26M66 16l-8 20 12 12-8 16" fill="none" stroke="#2c2f33" stroke-width="2.5" stroke-linejoin="round"/>',
  restrained: '<g fill="none" stroke="#efe6c8" stroke-width="3" opacity=".9"><path d="M14 28 86 72M14 72 86 28M50 8v84M8 50h84"/><path d="M50 26 71 37v26L50 74 29 63V37z"/></g>',
  stunned: `<g class="cond-orbit" fill="#ffe14d" stroke="#8a5a00" stroke-width="1.5">${[0, 1, 2].map(n => `<g class="cond-star" style="--n:${n}">${star(0, 0, 11)}</g>`).join('')}</g>`,
  unconscious: `${wash('#10163c', 0.45)}<g fill="#dfe6ff" stroke="#1b2354" stroke-width="3" paint-order="stroke" font-family="Georgia,serif" font-weight="700">${[[52, 40, 20, 0], [66, 26, 26, 1], [80, 8, 32, 2]].map(([x, y, s, n]) => `<text class="cond-doze" style="--n:${n}" x="${x}" y="${y}" font-size="${s}">Z</text>`).join('')}</g>`,
};

// Badges go round the lower edge, from the right; the last place says how many more.
const PLACES = [45, 90, 135], RADIUS = 48;
const at = deg => [50 + RADIUS * Math.cos(deg * Math.PI / 180), 50 + RADIUS * Math.sin(deg * Math.PI / 180)].map(v => Number(v.toFixed(1)));
const badge = (deg, color, inner, left = null) => {
  const [x, y] = at(deg);
  return `<g transform="translate(${x} ${y})"><circle r="18" fill="${color}" stroke="#0d0d12" stroke-width="2.5"/>${inner}
    ${left === null ? '' : `<circle cx="13" cy="13" r="13.5" fill="#0d0d12" stroke="#fff" stroke-width="1.5"/><text class="cond-left" x="13" y="20" font-size="${left > 9 ? 17 : 20}">${left}</text>`}</g>`;
};

// active: activeConditions(…), of which only numbers and this file's own text
// reach the page.
export function conditionsSvg(active) {
  if (!active.length) return '';
  // Those with a countdown first: they are the ones that change.
  const order = [...active].sort((a, b) => (a.left ?? 1e9) - (b.left ?? 1e9));
  const shown = order.length > PLACES.length ? order.slice(0, PLACES.length - 1) : order;
  const badges = shown.map((c, n) => badge(PLACES[n], c.color, `<g transform="scale(1.15) translate(-12 -12)">${glyph(c.key)}</g>`, c.left)).join('')
    + (shown.length < order.length ? badge(PLACES[2], '#33333d', `<text class="cond-left" y="7" font-size="19">+${order.length - shown.length}</text>`) : '');
  return `<svg class="conditions-art" viewBox="0 0 100 100" aria-hidden="true">${active.map(c => SHOWS[c.key] || '').join('')}${badges}</svg>`;
}

// The classes for the token's own picture: lying down, stone, see-through…
export const conditionClasses = active => (active.length ? ['conditioned', ...active.map(c => `is-${c.key}`)] : []);
