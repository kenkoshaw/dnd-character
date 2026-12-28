import { ctx, toast } from '../campaign.js';
import { squareCentre } from '../geometry.js';
import { insideMap } from '../walls.js';
import { enemyRingSvg } from '../hpRing.js';
import { esc } from '../ui/esc.js';
import { holdOnPointer } from './hold.js';

// Puts an NPC's token on the DM's pointer (hold.js), with the square it would
// land on outlined. A click on the map calls onPlace with that square's centre.
export function holdToken(rail, { label, image, onPlace }) {
  if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
  if (!ctx.viewMapId || !ctx.grid) { toast('No map to place it on yet.'); return; }
  if (rail.getTool()) rail.setTool(null);

  const add = (className, html = '') => {
    const el = document.createElement('div');
    el.className = className;
    el.innerHTML = html;
    el.hidden = true;
    ctx.world.el.appendChild(el);
    return el;
  };
  const square = add('place-square');
  const token = add('place-token', `<img src="${esc(image)}" alt="">${enemyRingSvg()}`);
  const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);

  holdOnPointer(rail, {
    draw(p) {
      token.hidden = !p;
      square.hidden = !p || !onMap(p);
      if (!p) return;
      const side = ctx.grid.cellPx;
      const centreOn = (el, at) => {
        el.style.cssText = `width:${side}px;height:${side}px;left:${at.x - side / 2}px;top:${at.y - side / 2}px`;
      };
      centreOn(token, p);
      centreOn(square, squareCentre(p.x, p.y, ctx.grid));
    },
    drop(p) {
      if (onMap(p)) onPlace(squareCentre(p.x, p.y, ctx.grid));
      else toast('That spot is off the map');
    },
    onEnd() { square.remove(); token.remove(); },
  });
  toast(`Click a square to place ${label} there. Esc cancels.`);
}
