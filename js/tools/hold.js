// Something held on the pointer until it is put on the map (an NPC's token, a
// spell): it follows the mouse and a click drops it. Esc, a right-click or
// picking a tool puts it away, as when aiming an attack. Touch has no hover:
// press shows it, moving the finger moves it and lifting drops it.
import { ctx } from '../campaign.js';

// draw(p, from): p the pointer in world px, null while it is off the map; from:
//   where the press began, null before it.
// drop(p, from): it was put down at p. Returning false keeps it on the pointer.
// pull: a mouse, too, drops it where the button is let go, not where it is pressed.
// onEnd(): it is off the pointer, dropped or not.
// → a function that puts it away.
export function holdOnPointer(rail, { draw, drop, pull = false, onEnd }) {
  const viewport = document.querySelector('#viewport');
  let last = null;   // where the pointer is on the screen; null while it is off the map
  let pressed = null; // the pointer that is moving it
  let from = null;
  let frame = 0;
  const off = [];
  const on = (target, type, fn, opt) => {
    target.addEventListener(type, fn, opt);
    off.push(() => target.removeEventListener(type, fn, opt));
  };
  const show = () => { frame = 0; draw(last && ctx.grid ? ctx.world.toWorld(last) : null, from); };
  const redraw = () => { frame ||= requestAnimationFrame(show); };
  const follow = e => { last = { clientX: e.clientX, clientY: e.clientY }; redraw(); };

  function letGo(e) {
    const p = ctx.grid ? ctx.world.toWorld(e) : null, began = from;
    pressed = from = null;
    if (!p) { end(); return; }
    if (drop(p, began || p) === false) redraw(); else end();
  }

  function onPointerDown(e) {
    const mouse = e.pointerType === 'mouse';
    if (mouse && (e.ctrlKey || e.button !== 0)) return true; // (Mac Ctrl+click is a right-click: the contextmenu that follows cancels.)
    if (mouse && !pull) { letGo(e); return true; }
    if (pressed !== null) return true; // a second finger does nothing
    pressed = e.pointerId;
    from = ctx.world.toWorld(e);
    try { viewport.setPointerCapture(pressed); } catch {} // moves and the release keep coming off the map
    follow(e);
    return true;
  }

  let over = false;
  function end() {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    off.forEach(f => f());
    viewport.classList.remove('aiming');
    rail.clearExclusive(end);
    onEnd();
  }

  rail.setExclusive(end);
  off.push(ctx.world.registerHandler(onPointerDown));
  on(viewport, 'pointermove', follow, { passive: true });
  on(viewport, 'pointerleave', () => { last = null; redraw(); });
  on(viewport, 'wheel', redraw, { passive: true }); // zooming moves the map under a still pointer
  on(viewport, 'pointerup', e => { if (e.pointerId === pressed) letGo(e); });
  for (const type of ['pointercancel', 'lostpointercapture']) on(viewport, type, e => { if (e.pointerId === pressed) end(); });
  on(window, 'keydown', e => { if (e.key === 'Escape') end(); else redraw(); }); // the arrow keys move the map
  on(window, 'contextmenu', e => { e.preventDefault(); e.stopPropagation(); end(); }, true);
  viewport.classList.add('aiming'); // the click belongs to this, as it does to an attack
  return end;
}
