import { cellRect, parseCellKey } from '../geometry.js';
import { ctx } from '../campaign.js';

const EDGE = 2; // px the players' fog reaches past the picture, so its edge never shows through

// Fog over the map. The Dungeon Master sees through it, and while the fog tool
// is on sees the unfinished fog. For everyone else it is the page's own
// background colour, so hidden map cannot be told from no map.
export function createFogLayer(worldEl, beforeEl) {
  const canvas = document.createElement('canvas');
  canvas.id = 'fogCanvas';
  worldEl.insertBefore(canvas, beforeEl); // between #monsters and #characters

  function draw() {
    if (!ctx.grid || !(ctx.grid.cellPx > 0) || !ctx.mapSize.w) return;
    const isDm = ctx.role?.kind === 'dm';
    const edge = isDm ? 0 : EDGE;
    const w = ctx.mapSize.w + 2 * edge, h = ctx.mapSize.h + 2 * edge;
    const g = canvas.getContext('2d');
    // Assigning width/height reallocs + clears even when unchanged — guard it.
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    else g.clearRect(0, 0, w, h);
    canvas.style.left = canvas.style.top = `${-edge}px`;
    g.fillStyle = isDm ? 'rgba(0, 0, 0, .5)' : getComputedStyle(document.body).backgroundColor;
    g.fillRect(0, 0, w, h);
    // Whole pixels: a square cut out at half a pixel would leave a faint line.
    const px = v => Math.round(v) + edge;
    for (const k of (isDm && ctx.fogSession?.revealed) || ctx.revealed) {
      const { col, row } = parseCellKey(k);
      const r = cellRect(col, row, ctx.grid);
      g.clearRect(px(r.x), px(r.y), px(r.x + r.w) - px(r.x), px(r.y + r.h) - px(r.y));
    }
  }
  return { draw };
}
