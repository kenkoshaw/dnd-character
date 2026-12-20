import { ctx } from '../campaign.js';
import { edgeSegment, cornerPoint, sameKeys } from '../walls.js';

const NS = 'http://www.w3.org/2000/svg';

// DM-only red lines on grid lines, above the fog wash. Players get nothing:
// the SVG stays empty for them. render() reads ctx.walls and skips the work
// unless the walls, the room, the grid or the role changed.
export function createWallLayer(worldEl, beforeEl) {
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'walls';
  worldEl.insertBefore(svg, beforeEl); // after the fog canvas, under the tokens
  const lines = document.createElementNS(NS, 'path');
  const preview = document.createElementNS(NS, 'path');
  preview.setAttribute('class', 'wall-preview');
  const dot = document.createElementNS(NS, 'circle');
  dot.setAttribute('class', 'wall-dot');
  dot.style.display = 'none';
  svg.append(lines, preview, dot);

  const pathOf = keys => {
    let d = '';
    for (const k of keys) {
      const s = edgeSegment(k, ctx.grid);
      if (s) d += `M${s.x1} ${s.y1}L${s.x2} ${s.y2}`;
    }
    return d;
  };

  let shown = { sig: '', walls: new Set() };
  function render() {
    const dm = ctx.role?.kind === 'dm' && ctx.grid?.cellPx > 0 && ctx.mapSize.w > 0;
    const sig = dm
      ? `${ctx.viewMapId}|${ctx.grid.cellPx}|${ctx.grid.offX}|${ctx.grid.offY}|${ctx.mapSize.w}|${ctx.mapSize.h}`
      : '';
    if (sig === shown.sig && (!dm || sameKeys(shown.walls, ctx.walls))) return;
    shown = { sig, walls: ctx.walls };
    if (!dm) { lines.removeAttribute('d'); hidePreview(); return; }
    svg.setAttribute('width', ctx.mapSize.w);
    svg.setAttribute('height', ctx.mapSize.h);
    lines.setAttribute('d', pathOf(ctx.walls));
  }

  // The wall tool's pull: keys to be added (or, erase, removed) and a dot on
  // the corner the press snapped to. Not part of render()'s change check.
  function showPreview({ keys = [], erase = false, corner = null }) {
    preview.setAttribute('d', pathOf(keys));
    preview.classList.toggle('erase', erase);
    if (corner) {
      const p = cornerPoint(corner, ctx.grid);
      dot.setAttribute('cx', p.x); dot.setAttribute('cy', p.y);
      dot.setAttribute('r', 5 / ctx.world.view.zoom);
      dot.style.display = '';
    } else dot.style.display = 'none';
  }
  function hidePreview() { preview.removeAttribute('d'); dot.style.display = 'none'; }

  return { render, showPreview, hidePreview };
}
