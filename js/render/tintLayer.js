// The tinted squares of the room on screen (js/tints.js). They lie straight on
// the map picture, under its grid, the tokens and the fog, so that for a player
// a tint on hidden map shows no more than the map does.
import { ctx } from '../campaign.js';
import { cellRect, parseCellKey } from '../geometry.js';
import { squareLook } from '../tints.js';

const GRAIN_PX = 256, GRAIN_SQUARES = 4; // the grit's picture, and how many squares of the map it covers each way

// Grit over the tints: uneven stains and fine dirt. One picture that repeats
// without a seam, always the same one, so that every browser shows the same.
let grain = null;
function grainPicture() {
  if (grain) return grain;
  grain = document.createElement('canvas');
  grain.width = grain.height = GRAIN_PX;
  let seed = 7919;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const smooth = t => t * t * (3 - 2 * t);
  // Soft noise, `step` pixels from one random value to the next.
  const noise = step => {
    const n = GRAIN_PX / step, at = Array.from({ length: n * n }, random);
    return (x, y) => {
      const cx = Math.floor(x / step), cy = Math.floor(y / step), u = smooth(x / step - cx), v = smooth(y / step - cy);
      const p = (i, j) => at[((cy + j) % n) * n + (cx + i) % n];
      return (p(0, 0) * (1 - u) + p(1, 0) * u) * (1 - v) + (p(0, 1) * (1 - u) + p(1, 1) * u) * v;
    };
  };
  const stains = noise(32), blots = noise(8), dirt = noise(2);
  const g = grain.getContext('2d'), picture = g.createImageData(GRAIN_PX, GRAIN_PX);
  for (let y = 0; y < GRAIN_PX; y++) for (let x = 0; x < GRAIN_PX; x++) {
    const dark = stains(x, y) * 0.16 + blots(x, y) * 0.12 + Math.max(0, dirt(x, y) - 0.55) * 0.55;
    picture.data[(y * GRAIN_PX + x) * 4 + 3] = Math.round(dark * 255); // black, more or less see-through
  }
  g.putImageData(picture, 0, 0);
  return grain;
}

export function createTintLayer(worldEl, beforeEl) {
  // Two sheets of the same squares. The first is multiplied with the picture,
  // so white paper takes the colour and black lines stay black; the second is
  // a thin wash that makes the colour show on dark pictures too (app.css).
  const sheets = ['multiply', 'wash'].map(name => {
    const canvas = document.createElement('canvas');
    canvas.className = `tint-${name}`;
    canvas.hidden = true;
    worldEl.insertBefore(canvas, beforeEl);
    return canvas;
  });
  let drawn = null;

  // Everyone sees what is saved; the DM who is painting, the unfinished tints.
  function draw() {
    const tints = ctx.fogSession?.tints ?? ctx.tints, { grid } = ctx, { w, h } = ctx.mapSize;
    const squares = grid?.cellPx > 0 && w > 0 ? Object.entries(tints) : [];
    // The room is written for every NPC that moves: draw again only when it matters.
    const now = squares.length ? JSON.stringify([w, h, grid.cellPx, grid.offX, grid.offY, squares]) : '';
    if (now === drawn) return;
    drawn = now;
    for (const canvas of sheets) canvas.hidden = !squares.length; // no blending to pay for in a room without
    if (!squares.length) return;
    const [first, second] = sheets;
    for (const canvas of sheets) { canvas.width = w; canvas.height = h; }
    const g = first.getContext('2d'), px = Math.round; // whole pixels: no faint lines between squares
    for (const [key, id] of squares) {
      const { col, row } = parseCellKey(key), r = cellRect(col, row, grid);
      const { shade, specks } = squareLook(id, key);
      g.fillStyle = shade;
      g.fillRect(px(r.x), px(r.y), px(r.x + r.w) - px(r.x), px(r.y + r.h) - px(r.y));
      g.fillStyle = 'rgba(0, 0, 0, .13)';
      for (const s of specks) g.fillRect(r.x + s.x * r.w, r.y + s.y * r.h, s.w * r.w, s.h * r.h);
    }
    const grit = g.createPattern(grainPicture(), 'repeat');
    grit.setTransform(new DOMMatrix([1, 0, 0, 1, grid.offX, grid.offY]).scale(grid.cellPx * GRAIN_SQUARES / GRAIN_PX));
    g.globalCompositeOperation = 'source-atop'; // on the tinted squares only
    g.fillStyle = grit;
    g.fillRect(0, 0, w, h);
    second.getContext('2d').drawImage(first, 0, 0);
  }
  return { draw };
}
