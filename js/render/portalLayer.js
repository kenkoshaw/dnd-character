import { ctx } from '../campaign.js';
import { edgeSegment } from '../walls.js';
import { arrowPath, portalColor } from '../portals.js';

const NS = 'http://www.w3.org/2000/svg';

// The DM's portals, over the red of their walls: a line with an arrow on the
// side that is open, in one colour per pair. Players get nothing, as with walls.
export function createPortalLayer(worldEl, beforeEl) {
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'portals';
  worldEl.insertBefore(svg, beforeEl);
  const marks = document.createElementNS(NS, 'g'), preview = document.createElementNS(NS, 'g');
  svg.append(marks, preview);

  // p: a portal, or {key, side, way} for one that isn't there yet
  function mark(p, name = '') {
    const g = document.createElementNS(NS, 'g');
    const s = edgeSegment(p.key, ctx.grid);
    for (const d of [`M${s.x1} ${s.y1}L${s.x2} ${s.y2}`, arrowPath(p, ctx.grid)]) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      g.append(path);
    }
    g.style.stroke = p.pair ? portalColor(p.tint) : '#ffc46b';
    if (name) g.setAttribute('class', name);
    if (p.pair) g.dataset.portal = p.key;
    return g;
  }

  let chosen = null; // {mapId, key}
  let shown = '';
  function render() {
    const dm = ctx.role?.kind === 'dm' && ctx.grid?.cellPx > 0;
    const list = dm ? [...ctx.portals.values()] : [];
    const picked = chosen?.mapId === ctx.viewMapId ? chosen.key : null;
    const now = JSON.stringify([ctx.viewMapId, dm && ctx.grid, list, picked]);
    if (now === shown) return;
    shown = now;
    marks.replaceChildren(...list.map(p => mark(p, p.key === picked ? 'chosen' : '')));
    if (!dm) preview.replaceChildren();
  }

  return {
    render,
    choose: who => { chosen = who; render(); },
    showPreview: list => preview.replaceChildren(...list.map(p => mark(p))),
    hidePreview: () => preview.replaceChildren(),
  };
}
