import { ctx, toast } from '../campaign.js';
import { squareCentre } from '../geometry.js';
import { insideMap } from '../walls.js';
import { enemyRingSvg } from '../hpRing.js';
import { esc } from '../ui/esc.js';

// Puts an NPC's token on the DM's pointer, with the square it would land on
// outlined. A click on the map calls onPlace with that square's centre. Esc,
// a right-click or picking a tool puts it away, as when aiming an attack.
// Touch has no hover: press shows the token, moving the finger moves it and
// lifting places it.
export function holdToken(rail, { label, image, onPlace }) {
  if (rail !== ctx.rail || ctx.role?.kind !== 'dm') return;
  if (!ctx.viewMapId || !ctx.grid) { toast('No map to place it on yet.'); return; }
  const viewport = document.querySelector('#viewport');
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

  let last = null;   // where the pointer is on the screen; null while it is off the map
  let finger = null; // the touch that is moving the token
  let frame = 0;
  const off = [];
  const on = (target, type, fn, opt) => {
    target.addEventListener(type, fn, opt);
    off.push(() => target.removeEventListener(type, fn, opt));
  };
  const onMap = p => insideMap(p.x, p.y, ctx.grid, ctx.mapSize.w, ctx.mapSize.h);

  function draw() {
    frame = 0;
    const p = last && ctx.grid ? ctx.world.toWorld(last) : null;
    token.hidden = !p;
    square.hidden = !p || !onMap(p);
    if (!p) return;
    const side = ctx.grid.cellPx;
    const centreOn = (el, at) => {
      el.style.cssText = `width:${side}px;height:${side}px;left:${at.x - side / 2}px;top:${at.y - side / 2}px`;
    };
    centreOn(token, p);
    centreOn(square, squareCentre(p.x, p.y, ctx.grid));
  }
  const redraw = () => { frame ||= requestAnimationFrame(draw); };
  const follow = e => { last = { clientX: e.clientX, clientY: e.clientY }; redraw(); };

  function place(e) {
    const p = ctx.grid ? ctx.world.toWorld(e) : null;
    end();
    if (!p || !onMap(p)) { toast('That spot is off the map'); return; }
    onPlace(squareCentre(p.x, p.y, ctx.grid));
  }

  function onPointerDown(e) {
    if (e.pointerType === 'mouse') {
      if (!e.ctrlKey) place(e); // (Mac Ctrl+click is a right-click: the contextmenu that follows cancels.)
      return true;
    }
    if (finger !== null) return true; // a second finger does nothing
    finger = e.pointerId;
    try { viewport.setPointerCapture(finger); } catch {} // moves and the release keep coming off the map
    follow(e);
    return true;
  }

  function end() {
    cancelAnimationFrame(frame);
    off.forEach(f => f());
    square.remove();
    token.remove();
    viewport.classList.remove('aiming');
    rail.clearExclusive(end);
  }

  rail.setExclusive(end);
  off.push(ctx.world.registerHandler(onPointerDown));
  on(viewport, 'pointermove', follow, { passive: true });
  on(viewport, 'pointerleave', () => { last = null; redraw(); });
  on(viewport, 'wheel', redraw, { passive: true }); // zooming moves the map under a still pointer
  on(viewport, 'pointerup', e => { if (e.pointerId === finger) place(e); });
  for (const type of ['pointercancel', 'lostpointercapture']) on(viewport, type, e => { if (e.pointerId === finger) end(); });
  on(window, 'keydown', e => { if (e.key === 'Escape') end(); else redraw(); }); // the arrow keys move the map
  on(window, 'contextmenu', e => { e.preventDefault(); e.stopPropagation(); end(); }, true);
  viewport.classList.add('aiming'); // the click belongs to this, as it does to an attack
  toast(`Click a square to place ${label} there. Esc cancels.`);
}
