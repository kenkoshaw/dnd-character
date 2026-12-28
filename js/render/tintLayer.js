// The tinted squares of the room on screen (js/tints.js). They lie straight on
// the map picture, under its grid, the tokens and the fog, so that for a player
// a tint on hidden map shows no more than the map does.
import { ctx } from '../campaign.js';
import { cellRect, parseCellKey } from '../geometry.js';
import { squareLook } from '../tints.js';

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
    second.getContext('2d').drawImage(first, 0, 0);
  }
  return { draw };
}
