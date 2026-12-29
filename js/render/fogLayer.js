import { cellRect, parseCellKey } from '../geometry.js';
import { ctx } from '../campaign.js';
import { darkness } from '../spread.js';
import { sameKeys } from '../walls.js';

// How far the players' fog reaches past the picture, in its px. Zoomed out to all
// of the map it must still be a few px on screen, or a faint line shows its edge.
const edgeOf = ({ w, h }) => Math.max(2, Math.ceil(Math.max(w, h) / 100));

// Fog over the map. The Dungeon Master sees through it, and while the fog tool
// is on sees the unfinished fog. For everyone else it is the page's own
// background colour, so hidden map cannot be told from no map. Squares that
// light is spreading into (spreadPlay.js) are covered as far as it hasn't come.
export function createFogLayer(worldEl, beforeEl) {
  const canvas = document.createElement('canvas');
  canvas.id = 'fogCanvas';
  worldEl.insertBefore(canvas, beforeEl); // between #monsters and #characters
  // A graphics card that restarts gives it back empty, and players would see the whole map.
  canvas.addEventListener('contextrestored', () => { drawn = null; draw(); });

  let drawn = null; // what is on it: {look, open: a copy of the squares}, or null while light is spreading over it
  const color = isDm => (isDm ? 'rgba(0, 0, 0, .5)' : getComputedStyle(document.body).backgroundColor);

  function draw() {
    if (!ctx.grid || !(ctx.grid.cellPx > 0) || !ctx.mapSize.w) return;
    const isDm = ctx.role?.kind === 'dm';
    const edge = isDm ? 0 : edgeOf(ctx.mapSize);
    const w = ctx.mapSize.w + 2 * edge, h = ctx.mapSize.h + 2 * edge;
    const open = (isDm && ctx.fogSession?.revealed) || ctx.revealed, fill = color(isDm);
    // The room is written for every NPC that moves: draw again only when it matters.
    const look = [w, h, fill, ctx.grid.cellPx, ctx.grid.offX, ctx.grid.offY].join();
    if (!ctx.spread?.now() && drawn?.look === look && sameKeys(drawn.open, open)) return;
    drawn = { look, open: new Set(open) };
    const g = canvas.getContext('2d');
    // Assigning width/height reallocs + clears even when unchanged — guard it.
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    else g.clearRect(0, 0, w, h);
    canvas.style.left = canvas.style.top = `${-edge}px`;
    g.fillStyle = fill;
    g.fillRect(0, 0, w, h);
    for (const k of open) g.clearRect(...square(k, edge));
    drawSpread();
  }

  // Whole pixels: a square cut out at half a pixel would leave a faint line.
  function square(key, edge) {
    const { col, row } = parseCellKey(key), r = cellRect(col, row, ctx.grid), px = v => Math.round(v) + edge;
    return [px(r.x), px(r.y), px(r.x + r.w) - px(r.x), px(r.y + r.h) - px(r.y)];
  }

  // The dark that is left where light is spreading: a small picture, a few dots
  // to a square, drawn larger so that it is smooth. Only those squares are redrawn.
  let small = null; // {plan, canvas, squares: the path round them}
  function drawSpread() {
    const run = ctx.spread?.now();
    if (!run) { small = null; return; }
    drawn = null;
    const { plan, front } = run, { samples, field } = plan, edge = edgeOf(ctx.mapSize);
    if (small?.plan !== plan) {
      small = { plan, canvas: document.createElement('canvas'), squares: new Path2D() };
      small.canvas.width = plan.cols * samples;
      small.canvas.height = plan.rows * samples;
      for (const k of plan.cells) small.squares.rect(...square(k, edge));
    }
    const { width, height } = small.canvas, d = small.canvas.getContext('2d');
    const dots = d.createImageData(width, height);
    for (let i = 0; i < field.length; i++) dots.data[i * 4 + 3] = 255 * darkness(field[i], front);
    d.putImageData(dots, 0, 0);
    d.globalCompositeOperation = 'source-in';
    d.fillStyle = color(false);
    d.fillRect(0, 0, width, height);
    const g = canvas.getContext('2d'), { cellPx } = ctx.grid, box = cellRect(plan.col, plan.row, ctx.grid);
    const at = [box.x + edge, box.y + edge, plan.cols * cellPx, plan.rows * cellPx];
    g.save();
    g.clip(small.squares);
    g.clearRect(...at);
    g.drawImage(small.canvas, ...at);
    g.restore();
  }
  return { draw, drawSpread };
}
